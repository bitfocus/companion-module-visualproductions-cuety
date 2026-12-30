// Runs the module under Companion's own host library, so tests exercise the same upgrade scripts, option checks
// and lifecycle as a real Companion. Set MODULE_ENTRY to test a packaged build instead of the source.
import assert from 'node:assert/strict'
import dgram from 'node:dgram'
import fs from 'node:fs'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { InstanceWrapper, registerLoggingSink } from '@companion-module/host'
import * as validate from '@companion-module/host/validate'

const root = fileURLToPath(new URL('..', import.meta.url))
const readJson = (...parts) => JSON.parse(fs.readFileSync(path.join(root, ...parts), 'utf8'))

const entry = process.env.MODULE_ENTRY ?? readJson('package.json').main
const imported = await import(pathToFileURL(path.resolve(root, entry)).href)

/** The module class, with anything else the entrypoint exports attached to it */
export const Module = imported.default
// Companion only looks for this export, and runs no upgrade scripts if it is missing
export const upgradeScripts = imported.UpgradeScripts
assert.ok(Array.isArray(upgradeScripts), `${entry} does not export UpgradeScripts`)
const apiVersion = readJson('node_modules/@companion-module/base/package.json').version

const logs = []
registerLoggingSink((source, level, message) => logs.push({ source, level, message }))

/** Wait until check() is true */
export async function waitFor(check, message, timeout = 5000) {
	const end = Date.now() + timeout
	while (!check()) {
		if (Date.now() > end) assert.fail(`Timed out waiting for ${message}`)
		await sleep(10)
	}
}

const wrap = (value) =>
	value !== null && typeof value === 'object' && 'isExpression' in value ? value : { isExpression: false, value }
const wrapAll = (options) => Object.fromEntries(Object.entries(options).map(([id, value]) => [id, wrap(value)]))

function isHidden(field, options) {
	if (!field.isVisibleExpression) return false
	// The expressions used here are also valid JavaScript once the options are filled in
	const code = field.isVisibleExpression.replace(/\$\(options:(\w+)\)/g, (_, id) =>
		JSON.stringify(options[id]?.value ?? null),
	)
	return !new Function(`return (${code})`)()
}

// The checks Companion makes in shared-lib/lib/ValidateInputValue.ts
function checkValue(field, value) {
	switch (field.type) {
		case 'textinput':
		case 'secret-text':
			return validate.validateTextValue(value, field)
		case 'number':
			return validate.validateNumberValue(value, field)
		case 'checkbox':
			return validate.validateCheckboxValue(value)
		case 'colorpicker':
			return validate.validateColorValue(value, field)
		case 'dropdown':
			return validate.validateDropdownValue(value, field)
		case 'multidropdown':
			return validate.validateMultiDropdownValue(value, field)
		default:
			return { sanitisedValue: value, validationError: undefined }
	}
}

/** Check saved options as Companion does before running an action. Throws if Companion would refuse them */
function parseOptions(definition, options, expressions = {}) {
	const parsed = {}
	const errors = []
	for (const field of definition.options) {
		if (isHidden(field, options)) {
			parsed[field.id] = structuredClone(field.default)
			continue
		}
		let value = options[field.id]?.value
		if (options[field.id]?.isExpression) {
			assert.ok(value in expressions, `The test gives no result for the expression ${value}`)
			value = expressions[value]
		}
		const { sanitisedValue, validationError } = checkValue(field, value)
		if (validationError && !field.allowInvalidValues) errors.push(`${field.id}: ${validationError}`)
		parsed[field.id] = sanitisedValue
	}
	if (errors.length > 0) throw new Error(`Companion refuses ${definition.id}: ${errors.join(', ')}`)
	return parsed
}

// Shared UDP ports, as Companion's SharedUdpManager provides them: one socket per port, and every member gets
// every message
const ports = new Map()
let nextHandle = 0

async function joinPort(portNumber, member) {
	let port = ports.get(portNumber)
	if (!port) {
		const socket = dgram.createSocket('udp4')
		port = { portNumber, socket, members: new Map() }
		ports.set(portNumber, port)
		socket.on('message', (message, source) => port.members.forEach((m) => m.onMessage(message, source)))
		port.ready = new Promise((resolve, reject) => {
			socket.once('error', (error) => {
				ports.delete(portNumber)
				reject(error)
			})
			socket.bind(portNumber, resolve)
		})
	}
	await port.ready
	const handleId = `handle${nextHandle++}`
	port.members.set(handleId, member)
	return handleId
}

const portOf = (handleId) => [...ports.values()].find((port) => port.members.has(handleId))

function leavePort(handleId) {
	const port = portOf(handleId)
	if (!port) return
	port.members.delete(handleId)
	if (port.members.size > 0) return
	ports.delete(port.portNumber)
	port.socket.close()
}

/** The number of shared ports in use */
export const openPorts = () => ports.size

/** Start a connection. upgradeIndex is the last upgrade script the saved config has been through */
export async function startModule({
	config,
	secrets = {},
	upgradeIndex = upgradeScripts.length - 1,
	firstRun = false,
}) {
	const t = { statuses: [], variables: {}, actions: {}, feedbacks: {}, presets: {}, logs }
	logs.length = 0
	const feedbackValues = {}
	const byId = (definitions) => Object.fromEntries(definitions.map((definition) => [definition.id, definition]))
	const setValues = (values) => values.forEach(({ id, value }) => (t.variables[id] = value))
	const host = {
		setStatus: (status, message) => t.statuses.push({ status, message }),
		setActionDefinitions: (definitions) => (t.actions = byId(definitions)),
		setFeedbackDefinitions: (definitions) => (t.feedbacks = byId(definitions)),
		setVariableDefinitions: (definitions, values) => {
			t.variableDefinitions = byId(definitions)
			setValues(values)
		},
		setVariableValues: setValues,
		setPresetDefinitions: (structure, presets) => Object.assign(t, { structure, presets }),
		updateFeedbackValues: (values) => values.forEach(({ id, value }) => (feedbackValues[id] = value)),
		saveConfig: (newConfig, newSecrets) => Object.assign(t, { config: newConfig, secrets: newSecrets }),
		setCustomVariable: () => {},
		sharedUdpSocketJoin: ({ portNumber }) => {
			const handle = joinPort(portNumber, {
				onMessage: async (message, source) =>
					instance.sharedUdpSocketMessage({ handleId: await handle, portNumber, message, source }),
			})
			t.receive = async (text, address) =>
				instance.sharedUdpSocketMessage({
					handleId: await handle,
					portNumber,
					message: Buffer.from(text),
					source: { address, port: 7000, family: 'IPv4', size: text.length },
				})
			t.breakSocket = async (errorMessage) => {
				const handleId = await handle
				leavePort(handleId)
				await instance.sharedUdpSocketError({ handleId, errorMessage })
			}
			return handle
		},
		sharedUdpSocketLeave: async ({ handleId }) => leavePort(handleId),
		sharedUdpSocketSend: async ({ handleId, message, address, port }) => {
			if (t.sendError) throw new Error(t.sendError)
			const joined = portOf(handleId)
			if (!joined) throw new Error('Not a member of the socket')
			joined.socket.send(message, port, address)
		},
	}
	const instance = new InstanceWrapper('test', host, Module, upgradeScripts, apiVersion)
	const saved = await instance.init({
		label: 'test',
		isFirstInit: firstRun,
		config,
		secrets,
		lastUpgradeIndex: upgradeIndex,
	})
	t.config = saved.updatedConfig
	t.secrets = saved.updatedSecrets
	t.instance = instance
	t.status = () => t.statuses.at(-1)?.status
	t.destroy = () => instance.destroy()

	/** Upgrade a saved action's options, then check them. Returns the options the module would be given */
	t.upgradeAction = async (actionId, options, { upgradeIndex = -1, expressions } = {}) => {
		const action = { id: 'a', controlId: 'bank:test', actionId, options: wrapAll(options), upgradeIndex }
		const { updatedActions } = await instance.upgradeActionsAndFeedbacks(null, [action], [])
		const upgraded = updatedActions[0] ?? action
		assert.ok(t.actions[upgraded.actionId], `Action ${upgraded.actionId} does not exist`)
		return {
			actionId: upgraded.actionId,
			options: parseOptions(t.actions[upgraded.actionId], upgraded.options, expressions),
		}
	}
	const execute = async (action) => {
		const result = await instance.executeAction({ id: 'a', controlId: 'bank:test', ...action }, undefined)
		if (!result.success) throw new Error(result.errorMessage)
		return result.result
	}
	/** Press a button saved by this version of the module. Options left out get their default */
	t.run = async (actionId, options = {}, expressions) => {
		const definition = t.actions[actionId]
		assert.ok(definition, `Action ${actionId} does not exist`)
		const defaults = Object.fromEntries(definition.options.map((field) => [field.id, field.default]))
		return execute({ actionId, options: parseOptions(definition, wrapAll({ ...defaults, ...options }), expressions) })
	}
	/** Do what a button made from a preset does. part is down, up, rotate_left or rotate_right */
	t.runPreset = async (presetId, part, values = {}) => {
		const local = (name) => `$(local:${name})`
		const expressions = Object.fromEntries(Object.entries(values).map(([name, value]) => [local(name), value]))
		for (const { actionId, options } of t.presets[presetId].steps[0][part]) {
			// Companion leaves out what an action doesn't have, such as the playback for Release All
			const known = t.actions[actionId].options.map(({ id }) => id)
			const used = Object.fromEntries(Object.entries(options).filter(([id]) => known.includes(id)))
			await t.run(actionId, used, expressions)
		}
	}
	/** Press a button saved by an older version of the module */
	t.runSaved = async (actionId, options, context) => execute(await t.upgradeAction(actionId, options, context))

	const addFeedback = async (feedbackId, options) => {
		const definition = t.feedbacks[feedbackId]
		assert.ok(definition, `Feedback ${feedbackId} does not exist`)
		const id = `feedback${Object.keys(feedbackValues).length}`
		feedbackValues[id] = undefined
		const parsed = parseOptions(definition, options)
		await instance.updateFeedbacks({ [id]: { id, controlId: 'bank:test', feedbackId, options: parsed } })
		await waitFor(() => feedbackValues[id] !== undefined, `the first value of feedback ${feedbackId}`)
		return () => feedbackValues[id]
	}
	/** Add a feedback to a button. Returns a function giving its latest value, as Companion would show it */
	t.feedback = async (feedbackId, options = {}) => {
		const defaults = Object.fromEntries((t.feedbacks[feedbackId]?.options ?? []).map(({ id, default: d }) => [id, d]))
		return addFeedback(feedbackId, wrapAll({ ...defaults, ...options }))
	}
	/** Load a feedback saved by an older version of the module */
	t.savedFeedback = async (feedbackId, options, { upgradeIndex = -1 } = {}) => {
		const feedback = { id: 'f', controlId: 'bank:test', feedbackId, options: wrapAll(options), upgradeIndex }
		const { updatedFeedbacks } = await instance.upgradeActionsAndFeedbacks(null, [], [feedback])
		const upgraded = updatedFeedbacks[0] ?? feedback
		return addFeedback(upgraded.feedbackId, upgraded.options)
	}
	return t
}

/** Check that Companion accepts everything the module offers: config defaults, option defaults and presets */
export async function assertDefinitionsAreValid(t) {
	const problems = []
	const attempt = (label, check) => {
		try {
			check()
		} catch (e) {
			problems.push(`${label}: ${e.message}`)
		}
	}
	// An empty default is a field the user has to fill in
	const defaultsOf = (fields) => fields.filter((field) => field.default !== undefined && field.default !== '')
	for (const field of defaultsOf(await t.instance.getConfigFields())) {
		const { validationError } = checkValue(field, field.default)
		if (validationError) problems.push(`config ${field.id}: ${validationError}`)
	}
	for (const definition of [...Object.values(t.actions), ...Object.values(t.feedbacks)]) {
		for (const field of defaultsOf(definition.options)) {
			attempt(`default of ${definition.id}`, () =>
				parseOptions(
					{ id: definition.id, options: [{ ...field, isVisibleExpression: undefined }] },
					wrapAll({ [field.id]: field.default }),
				),
			)
		}
	}
	const checkEntry = (label, definitions, id, options) => {
		if (id.startsWith('internal:')) return
		if (!definitions[id]) return problems.push(`${label}: ${id} does not exist`)
		const wrapped = wrapAll(options ?? {})
		// Expressions and variables only have a value inside Companion
		const known = definitions[id].options.filter(
			(field) => !wrapped[field.id]?.isExpression && !String(wrapped[field.id]?.value).includes('$('),
		)
		attempt(label, () => parseOptions({ id, options: known }, wrapped))
	}
	for (const [presetId, preset] of Object.entries(t.presets)) {
		const label = `preset ${presetId}`
		for (const feedback of preset.feedbacks ?? []) {
			checkEntry(label, t.feedbacks, feedback.feedbackId, feedback.options)
		}
		for (const action of (preset.steps ?? []).flatMap((step) => Object.values(step).flat())) {
			if (action?.actionId) checkEntry(label, t.actions, action.actionId, action.options)
		}
	}
	const warnings = logs.filter(
		({ level, source }) => ['warn', 'error'].includes(level) && /Preset|InstanceWrapper|Manager/.test(source),
	)
	problems.push(...warnings.map(({ message }) => message))
	assert.deepEqual(problems, [])
}
