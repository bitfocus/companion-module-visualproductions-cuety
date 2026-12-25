import { InstanceStatus } from '@companion-module/base'
import { STATUS_QUERIES, commands } from './protocol.js'

export const TIMING = {
	// How often to ask for the state, or only whether the LPU is there when polling is off
	poll: 1000,
	heartbeat: 5000,
	// How many of those may go unanswered before the LPU is reported as offline
	pollMisses: 5,
	heartbeatMisses: 3,
	// Wait this long before opening the port again after an error
	reopen: 5000,
}

/**
 * The UDP connection to an LPU-2.
 *
 * The LPU-2 sends changes to the last clients it heard from, but only remembers four (by address and port)
 * until it is power cycled. So always send from the same port, or every restart would take up another place.
 * Companion shares that port between connections, so several LPUs can be used at once.
 */
export class Connection {
	#instance
	#options
	#socket
	#open = false
	#closed = false
	#timer
	#reopenTimer
	#unanswered = 0
	#status

	/** options: host, port, localPort, poll, onMessage(text) */
	constructor(instance, options) {
		this.#instance = instance
		this.#options = options
		this.#setStatus(InstanceStatus.Connecting)
		this.#openSocket()
	}

	get isOnline() {
		return this.#status === InstanceStatus.Ok
	}

	send(message) {
		if (!this.#open) {
			this.#instance.log('warn', `Not connected, command not sent: ${message}`)
			return
		}
		this.#instance.log('debug', `Sending ${message}`)
		this.#transmit(message)
	}

	close() {
		this.#closed = true
		clearInterval(this.#timer)
		clearTimeout(this.#reopenTimer)
		// While the port is still being opened it can't be closed, so 'listening' does that instead
		if (this.#open) this.#socket.close()
		this.#open = false
	}

	#openSocket() {
		const { host, localPort, poll, onMessage } = this.#options
		const socket = this.#instance.createSharedUdpSocket('udp4')
		this.#socket = socket

		socket.on('message', (data, source) => {
			// Other connections can share this port
			if (this.#closed || source.address !== host) return
			this.#unanswered = 0
			if (!this.isOnline) {
				this.#setStatus(InstanceStatus.Ok)
				// Catch up on what changed while the LPU was away. Polling does that by itself
				if (!poll) this.#query()
			}
			onMessage(data.toString())
		})
		socket.on('listening', () => {
			if (this.#closed) {
				socket.close()
				return
			}
			this.#open = true
			this.#unanswered = 0
			this.#transmit(commands.hello())
			this.#query()
			this.#timer = setInterval(() => this.#tick(), poll ? TIMING.poll : TIMING.heartbeat)
		})
		socket.on('error', (error) => {
			if (this.#closed || socket !== this.#socket) return
			this.#open = false
			this.#socket = undefined
			clearInterval(this.#timer)
			const reason =
				error.code === 'EADDRINUSE' || /EADDRINUSE/.test(error.message)
					? `Local port ${localPort} is used by another program`
					: error.message
			this.#setStatus(InstanceStatus.ConnectionFailure, reason)
			this.#reopenTimer = setTimeout(() => this.#openSocket(), TIMING.reopen)
		})
		socket.bind(localPort)
	}

	#tick() {
		const { host, poll } = this.#options
		if (this.#unanswered >= (poll ? TIMING.pollMisses : TIMING.heartbeatMisses)) {
			this.#setStatus(InstanceStatus.ConnectionFailure, `No answer from ${host}`)
		}
		this.#unanswered++
		if (poll) this.#query()
		else this.#transmit(commands.hello())
	}

	#query() {
		for (const query of STATUS_QUERIES) this.#transmit(query)
	}

	#transmit(message) {
		this.#socket.send(message, this.#options.port, this.#options.host)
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
