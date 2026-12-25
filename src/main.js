import { isIPv4 } from 'node:net'
import { setTimeout as sleep } from 'node:timers/promises'
import { InstanceBase, InstanceStatus, Regex } from '@companion-module/base'
import { setupActions } from './actions.js'
import { Connection, TIMING } from './connection.js'
import { setupFeedbacks } from './feedbacks.js'
import { setupPresets } from './presets.js'
import { commands, parseMessage } from './protocol.js'
import { DEFAULT_LOCAL_PORT, upgradeScripts } from './upgrades.js'
import { setupVariables, variableId } from './variables.js'

export const UpgradeScripts = upgradeScripts

// The feedbacks that show each property
const FEEDBACKS = { blackout: 'blackout_mode', button: 'playback_button', active: 'playback_active' }

const isPort = (value) => Number.isInteger(value) && value >= 1 && value <= 65535

export default class CuetyInstance extends InstanceBase {
	// Lets the tests run faster
	static TIMING = TIMING

	// The latest state from the LPU, by variable id
	state = {}
	// Playback buttons this module is holding down, by playback index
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
		// The presets' text uses the connection's label, which may have changed
		setupPresets(this)
		if (!changed) return

		await this.#disconnect()
		if (host !== config.host) {
			// This may be a different LPU, so forget the old one's state
			this.state = {}
			setupVariables(this)
			this.checkAllFeedbacks()
		}
		this.#connect()
	}

	async destroy() {
		await this.#disconnect()
	}

	#connect() {
		const { poll } = this.config
		const host = this.config.host?.trim()
		const port = Number(this.config.port)
		const localPort = Number(this.config.localPort)
		if (!host) {
			this.updateStatus(InstanceStatus.BadConfig, 'IP address is missing')
			return
		}
		// Companion only marks an invalid address, and imported settings aren't checked at all.
		// The answers are recognized by their address, so a host name can't work
		if (!isIPv4(host)) {
			this.updateStatus(InstanceStatus.BadConfig, `${host} is not an IP address`)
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
			onMessage: (message) => this.applyChanges(parseMessage(message)),
		})
	}

	async #disconnect() {
		// Don't leave a button held down on the LPU. Closing the port straight away would lose the message
		if (this.#held.size > 0) {
			for (const index of [...this.#held.keys()]) this.#letGo(index)
			await sleep(50)
		}
		this.connection?.close()
		this.connection = undefined
	}

	send(message) {
		if (this.connection) this.connection.send(message)
		else this.log('warn', `Not connected, command not sent: ${message}`)
	}

	/** Press a playback's button, and let go after a time in milliseconds */
	pressButton(index, duration) {
		// If it is still held from a previous press, finish that one first
		if (this.#held.has(index)) this.#letGo(index)
		this.send(commands.button(index, true))
		this.#held.set(
			index,
			setTimeout(() => this.#letGo(index), duration),
		)
	}

	#letGo(index) {
		clearTimeout(this.#held.get(index))
		this.#held.delete(index)
		this.send(commands.button(index, false))
	}

	setBlackout(on) {
		this.send(commands.blackout(on))
		// The state can't be asked for, so remember it in case the LPU doesn't report it
		if (this.connection?.isOnline) this.applyChanges([{ property: 'blackout', value: on }])
	}

	/** Update the variables and feedbacks from changes reported by the LPU */
	applyChanges(changes) {
		const values = {}
		const feedbacks = new Set()
		for (const { property, index, value } of changes) {
			const id = variableId(property, index)
			if (this.state[id] === value) continue
			this.state[id] = value
			values[id] = value
			if (FEEDBACKS[property]) feedbacks.add(FEEDBACKS[property])
		}
		if (Object.keys(values).length > 0) this.setVariableValues(values)
		if (feedbacks.size > 0) this.checkFeedbacks(...feedbacks)
	}

	getConfigFields() {
		return [
			{
				type: 'textinput',
				id: 'host',
				label: 'LPU-2 IP address',
				width: 6,
				regex: Regex.IP,
			},
			{
				type: 'number',
				id: 'port',
				label: 'LPU-2 port',
				width: 6,
				default: 7000,
				min: 1,
				max: 65535,
			},
			{
				type: 'checkbox',
				id: 'poll',
				label: 'Poll for active cue and other updates',
				tooltip: 'Ask the LPU-2 for its state every second',
				width: 6,
				default: true,
			},
			{
				type: 'number',
				id: 'localPort',
				label: 'Local port',
				tooltip:
					'The port on this computer that the LPU-2 answers to. Several connections can use the same one. Only change it if another program uses it',
				width: 6,
				default: DEFAULT_LOCAL_PORT,
				min: 1,
				max: 65535,
			},
		]
	}
}
