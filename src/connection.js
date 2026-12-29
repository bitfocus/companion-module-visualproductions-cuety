import { lookup } from 'node:dns/promises'
import { isIPv4 } from 'node:net'
import { setTimeout as sleep } from 'node:timers/promises'
import { InstanceStatus } from '@companion-module/base'
import { APP, IDENTIFY, messageNumber, parseAppMessage, parseModel, questions, renumber } from './app-protocol.js'
import { SETTINGS } from './options.js'
import { PLAYBACK_COUNT, STATUS_QUERIES, commands, parseMessage } from './protocol.js'

export const LPU1 = 'LPU-1'
export const LPU2 = 'LPU-2'

export const TIMING = {
	// How often to ask for the state, or only whether the LPU is there when polling is off
	poll: 1000,
	heartbeat: 5000,
	// How many of those may go unanswered before the LPU is reported as offline
	pollMisses: 5,
	heartbeatMisses: 3,
	// Wait this long before opening the port again after an error
	reopen: 5000,
	// Time between messages. An LPU loses some when more than about five arrive together
	spacing: 15,
	// Ask again when there is no answer after this long
	retry: 400,
}
// How many playbacks to check each time when polling
const GROUP = 4
const MAX_TRIES = 4

// What only the app's protocol tells about an LPU-2
const APP_ONLY = ['name', 'state', 'cues', 'blackout', ...Object.keys(SETTINGS)]

/**
 * The UDP connection to an LPU. It finds out by itself which model it is.
 *
 * An LPU-2 is controlled through its documented protocol. It sends changes to the last clients it heard from there,
 * but only remembers four (by address and port) until it is power cycled. So always send from the same port, or every
 * restart would take up another place. Companion shares that port between connections, so several LPUs can be used.
 *
 * An LPU-1 only has the protocol of the Cuety app. The LPU-2 has that too, and it is used for what the documented one
 * can't do: reading names, cue counts, the blackout state and whether a playback is starting or stopping, and reading
 * and changing a playback's settings.
 */
export class Connection {
	#instance
	#options
	// The LPU's IP address, once it is known. Answers are recognized by it
	#address
	#resolving = false
	#socket
	#open = false
	#closed = false
	#timer
	#reopenTimer
	#unanswered = 0
	#status
	// Set once it answers in the way that model is controlled
	#model
	// What it calls itself, even if it can't be controlled
	#label
	#nextRead = 1
	// Messages waiting to be sent. Commands go before questions
	#commands = []
	#questions = []
	#sendTimer
	// Questions to the app's port that weren't answered yet, by their number
	#asked = new Map()

	/** options: host, port, localPort, poll, onModel(model), onChanges(changes) */
	constructor(instance, options) {
		this.#instance = instance
		this.#options = options
		if (isIPv4(options.host)) this.#address = options.host
		this.#setStatus(InstanceStatus.Connecting)
		this.#openSocket()
	}

	get isOnline() {
		return this.#status === InstanceStatus.Ok
	}

	/**
	 * Send a command after the ones already waiting. With a key, it replaces a waiting one with the same key.
	 * onDone(sent) is called when it was sent, or with false when it won't be.
	 * Letting go of a button may not wait behind a long queue, because a short press would become a long one:
	 * - endsPress, the number of a playback: goes ahead of everything but the press it ends and others like it
	 * - passLevels: goes ahead of commands with a key only, so it stays in order with everything else
	 */
	send(message, key, { onDone, pressOf, endsPress, passLevels } = {}) {
		const text = typeof message === 'string' ? message : message.toString('hex')
		if (!this.#open || !this.#address) {
			this.#instance.log('warn', `Not connected, command not sent: ${text}`)
			onDone?.(false)
			return
		}
		this.#instance.log('debug', `Sending ${text}`)
		const command = {
			message,
			key,
			onDone,
			pressOf,
			endsPress,
			port: Buffer.isBuffer(message) ? APP.port : this.#options.port,
		}
		// Otherwise a quickly turned knob would leave a long queue. But it can't pass a command without a key, such as Go
		const last = this.#commands.findLastIndex((other) => other.key === undefined)
		const waiting = key === undefined ? -1 : this.#commands.findIndex((other, i) => i > last && other.key === key)
		if (endsPress !== undefined) {
			const mustWaitFor = (other) => other.pressOf === endsPress || other.endsPress !== undefined
			this.#commands.splice(this.#commands.findLastIndex(mustWaitFor) + 1, 0, command)
		} else if (passLevels) this.#commands.splice(last + 1, 0, command)
		else if (waiting === -1) this.#commands.push(command)
		else this.#commands[waiting] = command
		this.#sendNext()
	}

	/** Ask for a playback's name, intensity, speed or properties through the app's protocol */
	read(property, index) {
		if (this.isOnline) this.#askApp(questions[property](index))
	}

	/** Wait until all commands are sent */
	async finish() {
		while (this.#open && this.#commands.length > 0) await sleep(TIMING.spacing)
		// Closing the port straight away would lose the last one
		await sleep(50)
	}

	close() {
		this.#closed = true
		this.#stopTimers()
		clearTimeout(this.#reopenTimer)
		// While the port is still being opened it can't be closed, so 'listening' does that instead
		if (this.#open) this.#socket.close()
		this.#open = false
	}

	#stopTimers() {
		clearInterval(this.#timer)
		clearTimeout(this.#sendTimer)
		this.#sendTimer = undefined
		const dropped = this.#commands
		this.#commands = []
		for (const { onDone } of dropped) onDone?.(false)
		this.#forgetQuestions()
	}

	#forgetQuestions() {
		this.#questions = []
		this.#asked.clear()
	}

	#sendNext() {
		if (this.#sendTimer) return
		const next = this.#commands.shift() ?? this.#questions.shift()
		if (!next) return
		if (next.port === APP.port && next.isQuestion) {
			this.#asked.set(messageNumber(next.message), { ...next, tries: (next.tries ?? 0) + 1, time: Date.now() })
		}
		this.#socket.send(next.message, next.port, this.#address)
		next.onDone?.(true)
		this.#sendTimer = setTimeout(() => {
			this.#sendTimer = undefined
			this.#sendNext()
		}, TIMING.spacing)
	}

	#repeatLostQuestions() {
		const now = Date.now()
		for (const [number, question] of this.#asked) {
			if (now - question.time < TIMING.retry) continue
			this.#asked.delete(number)
			if (question.tries < MAX_TRIES) this.#questions.push({ ...question, message: renumber(question.message) })
		}
	}

	#openSocket() {
		const { localPort, poll } = this.#options
		const socket = this.#instance.createSharedUdpSocket('udp4')
		this.#socket = socket

		socket.on('message', (data, source) => {
			// Other connections can share this port
			if (this.#closed || socket !== this.#socket || source.address !== this.#address) return
			if (source.port === APP.port) this.#onAppMessage(data)
			else this.#onMessage(data)
		})
		socket.on('listening', () => {
			if (this.#closed) {
				socket.close()
				return
			}
			this.#open = true
			this.#unanswered = 0
			this.#find()
			this.#timer = setInterval(() => this.#tick(), poll ? TIMING.poll : TIMING.heartbeat)
		})
		socket.on('error', (error) => {
			if (this.#closed || socket !== this.#socket) return
			this.#open = false
			this.#socket = undefined
			this.#stopTimers()
			// It may still be open, after an error in sending
			try {
				socket.close()
			} catch {
				// It was closed already
			}
			const reason =
				error.code === 'EADDRINUSE' || /EADDRINUSE/.test(error.message)
					? `Local port ${localPort} is used by another program`
					: error.message
			this.#setStatus(InstanceStatus.ConnectionFailure, reason)
			this.#reopenTimer = setTimeout(() => this.#openSocket(), TIMING.reopen)
		})
		socket.bind(localPort)
	}

	// Only an LPU-2 answers here
	#onMessage(data) {
		this.#answered(LPU2)
		this.#options.onChanges(parseMessage(data.toString()))
	}

	#onAppMessage(data) {
		const label = parseModel(data)
		if (label !== undefined) {
			this.#label = label
			if (label === LPU1) this.#answered(LPU1)
			return
		}
		this.#asked.delete(messageNumber(data))
		const changes = parseAppMessage(data)
		if (this.#model === LPU1) {
			this.#answered(LPU1)
			this.#options.onChanges(changes)
		} else if (this.#model === LPU2) {
			this.#options.onChanges(changes.filter(({ property }) => APP_ONLY.includes(property)))
		}
	}

	/** It answered in the way this model is controlled, so it can be used */
	#answered(model) {
		this.#unanswered = 0
		if (this.isOnline && this.#model === model) return
		if (this.#model !== model) {
			this.#model = model
			this.#options.onModel(model)
		}
		this.#setStatus(InstanceStatus.Ok)
		// Catch up on what changed while the LPU was away
		this.#forgetQuestions()
		if (model === LPU2) this.#ask(...STATUS_QUERIES)
		this.#readAll()
	}

	#tick() {
		const { poll } = this.#options
		if (this.#address && this.#unanswered >= (poll ? TIMING.pollMisses : TIMING.heartbeatMisses)) {
			this.#setStatus(InstanceStatus.ConnectionFailure, this.#explainSilence())
		}
		this.#unanswered++
		// It may be another model when it comes back
		if (!this.isOnline) {
			this.#forgetQuestions()
			this.#find()
			return
		}
		if (this.#model === LPU2) this.#ask(...(poll ? STATUS_QUERIES : [commands.hello()]))
		// This also keeps an LPU-1 sending its changes
		this.#askApp(questions.blackout())
		this.#repeatLostQuestions()
		// Skip this while everything is still being read
		if (poll && this.#questions.length < STATUS_QUERIES.length + GROUP * 4) this.#readGroup()
	}

	#explainSilence() {
		const { host, port } = this.#options
		if (this.#label === LPU2) return `The LPU-2 at ${host} does not answer on port ${port}`
		if (this.#label && this.#label !== LPU1) return `${host} is a ${this.#label}, not an LPU-1 or LPU-2`
		return `No answer from ${host}`
	}

	/** Look up the address of a hostname again, as it can change while the LPU is away. Returns whether it is known */
	async #resolve() {
		const { host } = this.#options
		if (isIPv4(host)) return true
		if (this.#resolving) return false
		this.#resolving = true
		try {
			this.#address = (await lookup(host, { family: 4 })).address
		} catch (error) {
			if (!this.#closed && !this.#address) {
				this.#setStatus(InstanceStatus.ConnectionFailure, `Could not find ${host} (${error.code ?? error.message})`)
			}
		} finally {
			this.#resolving = false
		}
		return this.#address !== undefined
	}

	async #find() {
		if (!(await this.#resolve()) || !this.#open || this.isOnline) return
		this.#label = undefined
		this.#ask(commands.hello())
		this.#questions.push({ message: IDENTIFY, port: APP.port })
		this.#sendNext()
	}

	#readAll() {
		this.#nextRead = 1
		const playbacks = Array.from({ length: PLAYBACK_COUNT }, (_, i) => i + 1)
		// The most urgent first, as this takes a few seconds
		this.#askApp(questions.blackout(), ...playbacks.map(questions.properties), ...playbacks.map(questions.name))
		if (this.#model === LPU1) this.#askApp(...playbacks.map(questions.intensity), ...playbacks.map(questions.speed))
	}

	/** Check the next few playbacks, starting over after the last one */
	#readGroup() {
		for (let i = 0; i < GROUP; i++) {
			const index = this.#nextRead
			this.#askApp(questions.properties(index), questions.name(index))
			if (this.#model === LPU1) this.#askApp(questions.intensity(index), questions.speed(index))
			this.#nextRead = (index % PLAYBACK_COUNT) + 1
		}
	}

	#ask(...messages) {
		this.#questions.push(...messages.map((message) => ({ message, port: this.#options.port })))
		this.#sendNext()
	}

	#askApp(...messages) {
		this.#questions.push(...messages.map((message) => ({ message, port: APP.port, isQuestion: true })))
		this.#sendNext()
	}

	#setStatus(status, message) {
		const text = message ?? null
		if (this.#status === status && this.statusMessage === text) return
		this.#status = status
		this.statusMessage = text
		this.#instance.updateStatus(status, text)
		if (status === InstanceStatus.ConnectionFailure) this.#instance.log('warn', text)
	}
}
