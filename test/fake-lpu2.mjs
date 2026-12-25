// A fake LPU-2 that follows the UDP part of appendix A of the Cuety manual (revision 9), and what a
// real one was seen to do: its status answers go to every remembered client, 'hello' and changes end with a zero byte,
// a stopped playback has cue 256, flash needs a value, and turning blackout on or off is only reported when that changes it
import dgram from 'node:dgram'
import { once } from 'node:events'

const MAX_CLIENTS = 4

export async function fakeLpu2(port = 0) {
	const socket = dgram.createSocket('udp4')
	const playbacks = Array.from({ length: 64 }, () => ({ in: 0, sp: 0, bu: 0, ac: 0, cue: 0 }))
	const lpu = { received: [], clients: [], playbacks, blackout: 0, online: true }
	const name = (i) => `pb${String(i).padStart(2, '0')}`

	const sendTo = (client, message) => socket.send(message, client.port, client.address)
	/** Tell every remembered client about a change */
	lpu.push = (message) => lpu.clients.forEach((client) => sendTo(client, `${message}\0`))
	lpu.set = (i, key, value) => {
		playbacks[i - 1][key] = value
		lpu.push(`${name(i)}/${key}=${value}`)
	}
	/** The commands received, without the status queries */
	lpu.commands = () => lpu.received.filter((m) => !/^(hello|pbxx\/(int|spd|cue|ac))$/.test(m))

	const queries = {
		'pbxx/int': () => `pbxx/all/intensity=[${playbacks.map((p) => (p.in / 100).toFixed(2))}]`,
		'pbxx/spd': () => `pbxx/all/speed=[${playbacks.map((p) => (p.sp / 100).toFixed(2))}]`,
		'pbxx/cue': () => `pbxx/all/cue=[${playbacks.map((p) => p.cue || '-')}]`,
		'pbxx/ac': () => `pbxx/all/ac=[${playbacks.map((p) => p.ac)}]`,
	}

	socket.on('message', (data, source) => {
		if (!lpu.online) return
		const message = data.toString()
		lpu.received.push(message)
		const known = lpu.clients.some((c) => c.address === source.address && c.port === source.port)
		if (!known && lpu.clients.length < MAX_CLIENTS) lpu.clients.push(source)

		if (message === 'hello') return sendTo(source, 'hello\0')
		if (queries[message]) return lpu.clients.forEach((client) => sendTo(client, queries[message]()))
		if (message.startsWith('blackout=')) {
			const blackout = Number(message.slice(9))
			if (blackout !== lpu.blackout) lpu.push(message)
			lpu.blackout = blackout
			return
		}
		const [, flashed, on] = /^pb(\d\d)\/fl=([01])$/.exec(message) ?? []
		if (flashed) {
			playbacks[flashed - 1].cue = Number(on)
			lpu.push(`pb${flashed}/cue=${on === '1' ? 1 : 256}`)
			return lpu.set(Number(flashed), 'ac', Number(on))
		}
		const [, index, key, sign, value] = /^pb(\d\d)\/(in|sp|bu)=(\+\+|--)?(-?\d+)$/.exec(message) ?? []
		if (!index) return
		const current = playbacks[index - 1][key]
		const change = { '++': current + Number(value), '--': current - Number(value) }
		lpu.set(Number(index), key, sign ? change[sign] : Number(value))
	})
	socket.bind(port, '127.0.0.1')
	await once(socket, 'listening')
	lpu.port = socket.address().port
	lpu.close = () => socket.close()
	return lpu
}
