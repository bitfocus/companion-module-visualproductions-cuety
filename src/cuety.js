import { InstanceStatus, UDPHelper } from '@companion-module/base'

export const PLAYBACK_COUNT = 64
const POLL_INTERVAL = 1000
const STATE_REQUESTS = ['pbxx/int', 'pbxx/spd', 'pbxx/cue', 'pbxx/ac']

/** What the device calls each value, in messages about one playback and about all of them */
const FIELDS = {
	in: 'intensity',
	intensity: 'intensity',
	sp: 'speed',
	speed: 'speed',
	bu: 'button',
	ac: 'active',
	cue: 'cue',
}

const parseValue = (field, text) => (field === 'button' || field === 'active' ? Number.parseInt(text) > 0 : text)

/**
 * @returns {{ blackout: boolean } | { field: string, values: Map<number, string | boolean> } | undefined}
 */
export function parseMessage(message) {
	const blackout = /blackout=(\d+)/.exec(message)
	if (blackout) return { blackout: Number(blackout[1]) > 0 }

	const all = /^pbxx\/all\/(\w+)=\[?([^\]]*)/.exec(message)
	if (all && FIELDS[all[1]]) {
		const field = FIELDS[all[1]]
		const values = all[2].split(',').slice(0, PLAYBACK_COUNT)
		return { field, values: new Map(values.map((text, i) => [i + 1, parseValue(field, text.trim())])) }
	}

	const one = /^pb(\d+)\/(\w+)=(.*)/.exec(message)
	if (!one || !FIELDS[one[2]]) return undefined
	const playback = Number(one[1])
	if (playback < 1 || playback > PLAYBACK_COUNT) return undefined
	const field = FIELDS[one[2]]
	return { field, values: new Map([[playback, parseValue(field, one[3].trim())]]) }
}

export class Cuety {
	/** @type {boolean | undefined} */
	blackout
	playbacks = { intensity: {}, speed: {}, button: {}, active: {}, cue: {} }

	#udp
	#events
	#poll
	#releases = new Set()

	/**
	 * @param {{ host: string, port: number, poll: boolean }} options
	 * @param {{ onStatus: Function, onLog: Function, onBlackout: Function, onPlaybacks: Function }} events
	 */
	constructor({ host, port, poll }, events) {
		this.#events = events
		if (!host) {
			events.onStatus(InstanceStatus.BadConfig, 'Enter the address of the device')
			return
		}
		this.#udp = new UDPHelper(host, port)
		this.#udp.on('status_change', (status, message) => events.onStatus(status, message))
		this.#udp.on('error', (err) => events.onLog('error', `Network error: ${err.message}`))
		this.#udp.on('listening', () => {
			this.send('hello')
			this.#requestState()
		})
		this.#udp.on('data', (data) => this.#receive(data.toString()))
		if (poll) this.#poll = setInterval(() => this.#requestState(), POLL_INTERVAL)
	}

	destroy() {
		clearInterval(this.#poll)
		for (const timer of this.#releases) clearTimeout(timer)
		this.#udp?.destroy()
	}

	send(command) {
		this.#udp?.sendAsync(command).catch((err) => this.#events.onLog('warn', `Command failed: ${err.message}`))
	}

	sendToPlayback(playback, command) {
		this.send(`pb${String(playback).padStart(2, '0')}/${command}`)
	}

	/** Holds the button of a playback for a moment */
	pressButton(playback, duration) {
		this.sendToPlayback(playback, 'bu=1')
		const timer = setTimeout(() => {
			this.#releases.delete(timer)
			this.sendToPlayback(playback, 'bu=0')
		}, duration)
		this.#releases.add(timer)
	}

	#requestState() {
		for (const request of STATE_REQUESTS) this.send(request)
	}

	#receive(message) {
		const update = parseMessage(message)
		if (!update) return
		if ('blackout' in update) {
			this.blackout = update.blackout
			this.#events.onBlackout()
			return
		}
		const current = this.playbacks[update.field]
		const changed = [...update.values].filter(([playback, value]) => current[playback] !== value)
		if (!changed.length) return
		Object.assign(current, Object.fromEntries(changed))
		this.#events.onPlaybacks(update.field, changed)
	}
}
