import { InstanceBase, InstanceStatus } from '@companion-module/base'
import { SHORT_PRESS, setupActions } from './actions.js'
import { APP, appCommands } from './app-protocol.js'
import { Connection, LPU1, LPU2, TIMING } from './connection.js'
import { feedbacksFor, setupFeedbacks } from './feedbacks.js'
import { SETTINGS } from './options.js'
import { setupPresets } from './presets.js'
import { commands } from './protocol.js'
import { DEFAULT_LOCAL_PORT, DEFAULT_PORT, upgradeScripts } from './upgrades.js'
import { setupVariables, summary, variableId } from './variables.js'

export const UpgradeScripts = upgradeScripts

// Ignore what the LPU reports about something for this long after changing it, in milliseconds. That may have been sent
// before the change arrived, and would undo it in the next step of a quickly turned knob
const SETTLE = 300

const PRESET_DELAY = 500

const isPort = (value) => Number.isInteger(value) && value >= 1 && value <= 65535

export default class CuetyInstance extends InstanceBase {
	// Lets the tests run faster
	static TIMING = TIMING
	static APP = APP

	// The latest state from the LPU, by variable id
	state = {}
	// Which model was found. Until then, offer everything an LPU-2 can do
	model = LPU2
	// When this module last changed something itself, by variable id
	#changed = new Map()
	#presetTimer
	// What to read back once it has settled, by variable id
	#readBack = new Map()
	// Playback buttons this module is holding down, by playback index. The timer starts once the press is sent
	#held = new Map()

	async init(config) {
		this.config = config
		setupActions(this)
		setupFeedbacks(this)
		setupVariables(this)
		setupPresets(this)
		this.#connect()
	}

	async configUpdated(config) {
		const { host, port, localPort, poll } = this.config
		const changed =
			host !== config.host || port !== config.port || localPort !== config.localPort || poll !== config.poll
		this.config = config
		if (changed) await this.#disconnect()
		if (host !== config.host) {
			// This may be a different LPU, so forget the old one's state
			this.state = {}
			this.#changed.clear()
			setupVariables(this)
			this.checkAllFeedbacks()
		}
		// Their text uses the connection's label, which may have changed, and the names of the playbacks
		setupPresets(this)
		if (changed) this.#connect()
	}

	async destroy() {
		await this.#disconnect()
		clearTimeout(this.#presetTimer)
	}

	#connect() {
		const { poll } = this.config
		const host = this.config.host?.trim()
		const port = Number(this.config.port)
		const localPort = Number(this.config.localPort)
		if (!host) {
			this.updateStatus(InstanceStatus.BadConfig, 'Address is missing')
			return
		}
		if (!isPort(port) || !isPort(localPort)) {
			this.updateStatus(InstanceStatus.BadConfig, 'Port is missing or invalid')
			return
		}
		this.connection = new Connection(this, {
			host,
			port,
			localPort,
			poll: Boolean(poll),
			onModel: (model) => this.#setModel(model),
			onChanges: (changes) => this.#onChanges(changes),
		})
	}

	get commands() {
		return this.model === LPU1 ? appCommands : commands
	}

	#setModel(model) {
		this.log('info', `Found an ${model}`)
		this.state.lpu_model = model
		this.setVariableValues({ lpu_model: model })
		if (this.model === model) return
		this.model = model
		// The LPU-1 can't do everything
		setupActions(this)
		setupPresets(this)
	}

	async #disconnect() {
		this.#readBack.forEach((timer) => clearTimeout(timer))
		this.#readBack.clear()
		// Don't leave a button held down on the LPU
		if (this.#held.size > 0) {
			for (const index of [...this.#held.keys()]) this.#letGo(index)
			await this.connection?.finish()
		}
		this.connection?.close()
		this.connection = undefined
	}

	/** Send a command. See Connection.send for the options */
	send(message, options) {
		if (this.connection) {
			this.connection.send(message, options)
			return
		}
		this.log('warn', `Not connected, command not sent: ${message}`)
		options?.onDone?.(false)
	}

	/** Press a playback's button, and let go after a time in milliseconds */
	pressButton(index, duration) {
		const held = this.#held.get(index)
		if (held && held.duration > SHORT_PRESS) {
			// Letting go now would make it a short press, so finish it. Another long press would do the same again
			held.next = duration > SHORT_PRESS ? undefined : duration
			return
		}
		// If it is still held from a previous short press, finish that one first
		if (held) this.#letGo(index)
		const hold = { duration }
		this.#held.set(index, hold)
		// It may have to wait for other commands, and the LPU counts from when it arrives
		const onDone = (sent) => {
			if (this.#held.get(index) !== hold) return
			if (!sent) {
				this.#held.delete(index)
				return
			}
			hold.timer = setTimeout(() => {
				this.#letGo(index)
				if (hold.next) this.pressButton(index, hold.next)
			}, duration)
		}
		this.send(this.commands.button(index, true), { playback: index, press: 'start', onDone })
	}

	#letGo(index) {
		clearTimeout(this.#held.get(index)?.timer)
		this.#held.delete(index)
		this.send(this.commands.button(index, false), { playback: index, press: 'end' })
	}

	/** Release a playback that is active, or start it */
	togglePlayback(index) {
		const state = this.state[variableId('state', index)]
		// An LPU-2 may not answer this when four other devices contacted it first, but it does tell the app the state
		const isActive = this.state[variableId('active', index)] ?? (state && !['empty', 'stopped'].includes(state))
		if (isActive === undefined) {
			this.log('warn', `Playback ${index} not started or released: the LPU has not reported whether it is active`)
			return
		}
		if (isActive && state !== 'stopping') {
			this.send(this.commands.release(index), { playback: index })
			return
		}
		// In these modes it only runs while its button is held
		const mode = this.state[variableId('go_mode', index)]
		if (mode === 'flash' || mode === 'solo') {
			this.log(
				'warn',
				`Playback ${index} not started: its Go Mode is ${mode}, so it only runs while its button is held`,
			)
			// It may have been changed in the Cuety app since it was read
			this.connection?.read('properties', index)
			return
		}
		this.pressButton(index, SHORT_PRESS)
	}

	/** Go to the next cue, or start the playback */
	goForward(index) {
		if (this.model !== LPU1) {
			this.send(this.commands.goForward(index), { playback: index })
			return
		}
		// An LPU-1 only has the playback's button for this, which does something else in the other modes
		const mode = this.state[variableId('go_mode', index)]
		if (mode === 'go') this.pressButton(index, SHORT_PRESS)
		else this.log('warn', `Playback ${index} not changed: its Go Mode is ${mode ?? 'not known yet'}, and has to be go`)
	}

	setBlackout(on) {
		// Nothing may light up at an old level
		const options = { afterLevels: !on }
		if (this.model === LPU1) {
			// It can only be toggled
			if (this.state.blackout_mode === undefined) {
				this.log('warn', 'Blackout not changed: the LPU-1 has not reported whether it is on')
				return
			}
			if (this.state.blackout_mode === on) return
			this.send(this.commands.toggleBlackout(), options)
		} else {
			this.send(this.commands.blackout(on), options)
		}
		this.#assume('blackout', undefined, on)
	}

	/** Change a playback's intensity or speed by an amount, for an LPU that can only be given the new value */
	stepLevel(property, index, amount) {
		const current = this.state[variableId(property, index)]
		if (current === undefined) {
			this.log('warn', `Playback ${index} not changed: the LPU has not reported its ${property}`)
			return
		}
		const value = Math.min(Math.max(current + amount, property === 'speed' ? -100 : 0), 100)
		this.setLevel(property, index, value)
	}

	setLevel(property, index, value) {
		const command = property === 'speed' ? this.commands.setSpeed : this.commands.setIntensity
		this.send(command(index, value), { playback: index, levelKey: variableId(property, index) })
		if (this.model !== LPU1) return
		this.#assume(property, index, value)
		// The Cuety app may round it
		this.#readLater(property, index)
	}

	/** Change one of the settings behind PROPS in the Cuety app */
	setSetting(property, index, value) {
		const { name, choices } = SETTINGS[property]
		const current = this.state[variableId(property, index)]
		if (!choices) {
			if (value === 'toggle' && current === undefined) {
				this.log('warn', `Playback ${index} not changed: the LPU has not reported its settings`)
				return
			}
			value = value === 'toggle' ? !current : value === '1'
		}
		// Both models only have the app's commands for this
		this.send(appCommands.set[property](index, value), { playback: index })
		// Without any answer on the app's port, it may not have arrived either
		if (current !== undefined) this.#assume(property, index, value)
		else this.log('warn', `${name} of playback ${index} may not have changed: the LPU has not reported its settings`)
		this.#readLater('properties', index)
	}

	/** Read something back after changing it, as reports about it are ignored until it has settled */
	#readLater(property, index) {
		const id = variableId(property, index)
		clearTimeout(this.#readBack.get(id))
		this.#readBack.set(
			id,
			setTimeout(() => {
				this.#readBack.delete(id)
				this.connection?.read(property, index)
			}, SETTLE + 50),
		)
	}

	/** Show a change straight away, without waiting for the LPU to report it */
	#assume(property, index, value) {
		if (!this.connection?.isOnline) return
		this.#changed.set(variableId(property, index), Date.now())
		this.applyChanges([{ property, index, value }])
	}

	#onChanges(changes) {
		const now = Date.now()
		this.applyChanges(
			changes.filter(({ property, index }) => !(now - this.#changed.get(variableId(property, index)) < SETTLE)),
		)
	}

	/** Update the variables and feedbacks from changes reported by the LPU */
	applyChanges(changes) {
		const values = {}
		const feedbacks = new Set()
		const properties = new Set()
		for (const { property, index, value } of changes) {
			const id = variableId(property, index)
			if (this.state[id] === value) continue
			this.state[id] = value
			values[id] = value
			for (const feedback of feedbacksFor(property)) feedbacks.add(feedback)
			properties.add(property)
		}
		if (properties.size === 0) return
		if (properties.has('active') || properties.has('name')) {
			for (const [id, value] of Object.entries(summary(this.state))) {
				if (this.state[id] !== value) values[id] = this.state[id] = value
			}
		}
		this.setVariableValues(values)
		if (properties.has('name')) this.#updatePresetNames()
		if (feedbacks.size > 0) this.checkFeedbacks(...feedbacks)
	}

	/** Show the playbacks' names in the list of presets. The names arrive one by one, so wait for the rest */
	#updatePresetNames() {
		clearTimeout(this.#presetTimer)
		this.#presetTimer = setTimeout(() => setupPresets(this), PRESET_DELAY)
	}

	getConfigFields() {
		return [
			{
				type: 'textinput',
				id: 'host',
				label: 'Address',
				tooltip: 'The IP address or hostname of the LPU-1 or LPU-2. The module finds out which one it is',
				width: 6,
				default: '',
				minLength: 1,
			},
			{
				type: 'number',
				id: 'port',
				label: 'LPU-2 port',
				tooltip: 'Not used for an LPU-1',
				width: 6,
				default: DEFAULT_PORT,
				min: 1,
				max: 65535,
			},
			{
				type: 'checkbox',
				id: 'poll',
				label: 'Poll for active cue and other updates',
				tooltip: 'Keep asking the LPU for its state. Names and settings can take up to 20 seconds to update',
				width: 6,
				default: true,
			},
			{
				type: 'number',
				id: 'localPort',
				label: 'Local port',
				tooltip:
					'The port on this computer that the LPU answers to. Several connections can use the same one. Only change it if another program uses it',
				width: 6,
				default: DEFAULT_LOCAL_PORT,
				min: 1,
				max: 65535,
			},
		]
	}
}
