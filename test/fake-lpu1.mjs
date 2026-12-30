// A fake LPU that speaks the Cuety app's protocol, as a real LPU-1 (firmware 1.31) was seen to do
import dgram from 'node:dgram'
import { once } from 'node:events'

const float = (value) => {
	const data = Buffer.alloc(4)
	data.writeFloatLE(value)
	return data
}
const byte = (value) => Buffer.from([value, 0, 0, 0])

export async function fakeLpu1({ label = 'LPU-1', port = 0 } = {}) {
	const socket = dgram.createSocket('udp4')
	const playbacks = Array.from({ length: 64 }, (_, i) => ({
		name: `Look ${i + 1}`,
		in: 1,
		sp: 0,
		state: 1,
		cue: 0xff,
		flags: 2,
		mode: 0,
		repeat: 2,
	}))
	const lpu = { received: [], playbacks, blackout: 0, online: true, silent: false }
	const clients = new Map()

	const send = (client, object, type, field, index, value, asked) => {
		const header = Buffer.alloc(20)
		header.set([object, type, field, 0, index])
		if (asked) header.writeUInt16LE(0xffff, 10)
		header.writeUInt16LE(value.length, 12)
		if (asked) header.writeUInt16LE(asked, 14)
		socket.send(Buffer.concat([header, value]), client.port, client.address)
	}
	const push = (object, type, field, index, value) => {
		if (!lpu.silent) clients.forEach((client) => send(client, object, type | 0x80, field, index, value))
	}
	lpu.setState = (number, state, cue) => {
		Object.assign(playbacks[number - 1], { state, cue })
		push(0x29, 1, 0x2f, number - 1, byte(cue))
		push(0x29, 1, 0x24, number - 1, byte(state))
	}
	/** The commands received, as "object field playback value", without the questions */
	lpu.commands = () => lpu.received.filter((text) => !/^(29 (05|15|17|30)|28 4f)/.test(text))

	let count = 0
	socket.on('message', (data, source) => {
		if (!lpu.online || lpu.loses?.(++count)) return
		if (data.toString() === 'visual_identify') {
			const xml = `<?xml version="1.0" ?> <visual_identify label="${label}"> <version>1.31</version> </visual_identify>\0`
			socket.send(xml, source.port, source.address)
			return
		}
		if (data.length < 20) return
		clients.set(`${source.address}:${source.port}`, source)
		const [object, type, field, , index] = data
		const counter = data.readUInt16LE(14)
		const value = data.subarray(20)
		const hex = (number) => number.toString(16).padStart(2, '0')
		lpu.received.push([hex(object), hex(field), index + 1, value.toString('hex')].join(' ').trim())
		const answer = (answerType, answerValue) => send(source, object, answerType, field, index, answerValue, counter)
		const pb = playbacks[index]

		if (object === 0x28 && field === 0x4f) return answer(2, byte(lpu.blackout))
		if (object === 0x28 && field === 0x4e) {
			lpu.blackout ^= 1
			push(0x28, 2, 0x4f, 0, byte(lpu.blackout))
		} else if (object === 0x28 && field === 0x42) {
			playbacks.forEach(({ state }, i) => state > 1 && lpu.setState(i + 1, 1, 0xff))
		} else if (object === 0x29) {
			if (field === 0x05) return answer(0, Buffer.from(`${pb.name}\0`))
			if (field === 0x17) return answer(3, float(pb.in))
			if (field === 0x15) return answer(3, float(pb.sp))
			if (field === 0x30) {
				return answer(1, Buffer.from([(pb.mode << 4) | pb.flags, (pb.repeat << 4) | pb.state, 5, pb.cue]))
			}
			// Only the background is also reported to the others
			if (field === 0x1e) {
				pb.flags = (pb.flags & 2) | value[0]
				push(0x29, 2, 0x1d, index, value)
			}
			if (field === 0x3a) pb.flags = (pb.flags & 1) | (value[0] << 1)
			if (field === 0x21) pb.mode = value[0]
			if (field === 0x2e) pb.repeat = value[0]
			if (field === 0x42) lpu.setState(index + 1, 1, 0xff)
			if (field === 0x22) {
				push(0x29, 2, 0x50, index, value)
				if (value[0] === 0) lpu.setState(index + 1, 2, 0)
			}
			if (field === 0x23) lpu.setState(index + 1, value[0] ? 3 : 1, value[0] ? 0 : 0xff)
			if (field === 0x18) push(0x29, 3, 0x17, index, float((pb.in = value.readFloatLE(0))))
			if (field === 0x16) push(0x29, 3, 0x15, index, float((pb.sp = value.readFloatLE(0))))
		}
		answer(type, value)
	})
	socket.bind(port, '127.0.0.1')
	await once(socket, 'listening')
	lpu.port = socket.address().port
	lpu.close = () => socket.close()
	return lpu
}
