// The binary protocol of the Cuety app, which every LPU speaks. It isn't documented: this is what the app was seen
// to send to an LPU-1 (firmware 1.31) and an LPU-2 (firmware 1.33), and what they answered. See docs/app-protocol.md
import { CUE_COUNT, PLAYBACK_COUNT } from './protocol.js'

// Lets the tests use another port
export const APP = { port: 16945 }

// Every LPU answers this with XML that names its model
export const IDENTIFY = 'visual_identify'

const DEVICE = 0x28
const PLAYBACK = 0x29

const TYPE = { none: 0x1d, text: 0x00, number: 0x01, flag: 0x02, float: 0x03 }
// Added to the type of a change that wasn't asked for
const UNASKED = 0x80

// Be careful with new numbers: a message without a value can be a command, not only a question
const FIELD = {
	name: 0x05,
	speed: 0x15,
	setSpeed: 0x16,
	intensity: 0x17,
	setIntensity: 0x18,
	background: 0x1d,
	setBackground: 0x1e,
	setGoMode: 0x21,
	button: 0x22,
	flash: 0x23,
	state: 0x24,
	repeat: 0x2d,
	setRepeat: 0x2e,
	cue: 0x2f,
	properties: 0x30,
	exclusive: 0x39,
	setExclusive: 0x3a,
	release: 0x42,
	toggleBlackout: 0x4e,
	blackout: 0x4f,
	buttonState: 0x50,
}
const HEADER = 20
const NO_CUE = 0xff
export const STATES = ['empty', 'stopped', 'starting', 'running', 'stopping']
// What the PROPS button of the Cuety app calls Go Mode and Repeat, in the LPU's order
export const GO_MODES = ['go', 'toggle', 'flash', 'solo']
export const REPEATS = ['loop', 'bounce', 'random', 'off']
const isActive = (number) => number >= STATES.indexOf('starting')

// The LPU ignores a message with the same number as the last one. Several connections to it can share a port, so don't
// let them all start at the same number
let counter = Math.floor(Math.random() * 0xffff)
const nextNumber = () => (counter = (counter % 0xffff) + 1)

function message(object, type, field, index = 1, value = Buffer.alloc(0)) {
	const header = Buffer.alloc(HEADER)
	header.writeUInt8(object, 0)
	header.writeUInt8(type, 1)
	header.writeUInt16LE(field, 2)
	header.writeUInt16LE(index - 1, 4)
	header.writeUInt16LE(0xffff, 10)
	header.writeUInt16LE(value.length, 12)
	header.writeUInt16LE(nextNumber(), 14)
	return Buffer.concat([header, value])
}

function float(value) {
	const data = Buffer.alloc(4)
	data.writeFloatLE(value)
	return data
}

const flag = (field, index, on) => message(PLAYBACK, TYPE.flag, field, index, Buffer.from([on ? 1 : 0, 0, 0, 0]))
const number = (field, index, value) => message(PLAYBACK, TYPE.number, field, index, Buffer.from([value, 0, 0, 0]))
const playback = (field, index) => message(PLAYBACK, TYPE.none, field, index)

export const questions = {
	blackout: () => message(DEVICE, TYPE.none, FIELD.blackout),
	name: (index) => playback(FIELD.name, index),
	intensity: (index) => playback(FIELD.intensity, index),
	speed: (index) => playback(FIELD.speed, index),
	properties: (index) => playback(FIELD.properties, index),
}

/** The number of a message, which its answer repeats */
export const messageNumber = (data) => (data.length < HEADER ? 0 : data.readUInt16LE(14))

/** The same message, to send again */
export function renumber(data) {
	const copy = Buffer.from(data)
	copy.writeUInt16LE(nextNumber(), 14)
	return copy
}

/** The LPU-1's commands. An LPU-2 is only sent those in `set` */
export const appCommands = {
	setIntensity: (index, percent) =>
		message(PLAYBACK, TYPE.float, FIELD.setIntensity, index, float(Math.min(Math.max(percent, 0), 100) / 100)),
	setSpeed: (index, percent) =>
		message(PLAYBACK, TYPE.float, FIELD.setSpeed, index, float(Math.min(Math.max(percent, -100), 100) / 100)),
	button: (index, pressed) => flag(FIELD.button, index, pressed),
	// Without a state, as in older versions, there is nothing to send
	flash: (index, state) => (state === '' ? undefined : flag(FIELD.flash, index, state === '1')),
	set: {
		background: (index, on) => flag(FIELD.setBackground, index, on),
		exclusive: (index, on) => flag(FIELD.setExclusive, index, on),
		go_mode: (index, mode) => number(FIELD.setGoMode, index, GO_MODES.indexOf(mode)),
		repeat: (index, repeat) => number(FIELD.setRepeat, index, REPEATS.indexOf(repeat)),
	},
	release: (index) => playback(FIELD.release, index),
	releaseAll: () => message(DEVICE, TYPE.none, FIELD.release),
	toggleBlackout: () => message(DEVICE, TYPE.none, FIELD.toggleBlackout),
}

/** The model named in the answer to IDENTIFY, such as "LPU-1", or undefined for any other message */
export function parseModel(data) {
	return /<visual_identify\s[^>]*label="([^"]*)"/.exec(data.toString('latin1'))?.[1]
}

/** Read a message from the LPU. Returns the same kind of changes as parseMessage() */
export function parseAppMessage(data) {
	if (data.length < HEADER) return []
	const object = data.readUInt8(0)
	const type = data.readUInt8(1) & ~UNASKED
	const field = data.readUInt16LE(2)
	const index = data.readUInt16LE(4) + 1
	const value = data.subarray(HEADER)

	if (type === TYPE.none) return []
	if (object === DEVICE) {
		return field === FIELD.blackout && value.length > 0 ? [{ property: 'blackout', value: value[0] !== 0 }] : []
	}
	if (object !== PLAYBACK || index > PLAYBACK_COUNT) return []

	if (field === FIELD.name && type === TYPE.text) {
		return [{ property: 'name', index, value: value.toString().split('\0')[0].trim() }]
	}
	if (value.length < 4) return []
	const percent = () => Math.round(value.readFloatLE(0) * 100)
	const cue = (number) => ({ property: 'cue', index, value: number < CUE_COUNT ? number + 1 : '-' })
	const choice = (property, choices, number) => (number in choices ? [{ property, index, value: choices[number] }] : [])
	const state = (number) =>
		number in STATES
			? [
					{ property: 'state', index, value: STATES[number] },
					{ property: 'active', index, value: isActive(number) },
				]
			: []
	switch (field) {
		case FIELD.intensity:
		case FIELD.setIntensity:
			return type === TYPE.float ? [{ property: 'intensity', index, value: percent() }] : []
		case FIELD.speed:
		case FIELD.setSpeed:
			return type === TYPE.float ? [{ property: 'speed', index, value: percent() }] : []
		case FIELD.button:
		case FIELD.buttonState:
			return [{ property: 'button', index, value: value[0] !== 0 }]
		case FIELD.state:
			return state(value[0])
		case FIELD.cue:
			return [cue(value[0])]
		case FIELD.background:
		case FIELD.setBackground:
			return [{ property: 'background', index, value: value[0] !== 0 }]
		case FIELD.exclusive:
		case FIELD.setExclusive:
			return [{ property: 'exclusive', index, value: value[0] !== 0 }]
		case FIELD.setGoMode:
			return choice('go_mode', GO_MODES, value[0])
		case FIELD.repeat:
		case FIELD.setRepeat:
			return choice('repeat', REPEATS, value[0])
		case FIELD.properties: {
			// Two of these bytes hold two things each
			const number = value[1] & 0x0f
			return [
				...state(number),
				cue(isActive(number) ? value[3] : NO_CUE),
				{ property: 'cues', index, value: value[2] },
				{ property: 'background', index, value: (value[0] & 1) !== 0 },
				{ property: 'exclusive', index, value: (value[0] & 2) !== 0 },
				...choice('go_mode', GO_MODES, value[0] >> 4),
				...choice('repeat', REPEATS, value[1] >> 4),
			]
		}
		default:
			return []
	}
}
