// The LPU-2's UDP text protocol, from appendix A of the Cuety manual (revision 9)

export const PLAYBACK_COUNT = 64
export const CUE_COUNT = 48

const pad = (index) => String(index).padStart(2, '0')

export const commands = {
	hello: () => 'hello',
	setIntensity: (index, percent) => `pb${pad(index)}/in=${percent}`,
	increaseIntensity: (index, percent) => `pb${pad(index)}/in=++${percent}`,
	decreaseIntensity: (index, percent) => `pb${pad(index)}/in=--${percent}`,
	setSpeed: (index, percent) => `pb${pad(index)}/sp=${percent}`,
	increaseSpeed: (index, percent) => `pb${pad(index)}/sp=++${percent}`,
	decreaseSpeed: (index, percent) => `pb${pad(index)}/sp=--${percent}`,
	// Imitates the button in the Cuety app: a short press is Go, a long press releases the playback
	button: (index, pressed) => `pb${pad(index)}/bu=${pressed ? 1 : 0}`,
	// The manual's example has no value, but a real LPU-2 ignores that. It needs 1 or 0
	flash: (index, state) => `pb${pad(index)}/fl${state === '' ? '' : `=${state}`}`,
	release: (index) => `pb${pad(index)}/re`,
	goForward: (index) => `pb${pad(index)}/go+`,
	goBack: (index) => `pb${pad(index)}/go-`,
	jump: (index, cue) => `pb${pad(index)}/ju=${cue}`,
	// These two take a fraction, not a percentage
	setAllIntensity: (fraction) => `pbxx/int=${fraction}`,
	setAllSpeed: (fraction) => `pbxx/spd=${fraction}`,
	releaseAll: () => 'release',
	blackout: (on) => `blackout=${on ? 1 : 0}`,
}

// Ask for the state of every playback. There is no documented way to ask for the blackout state
export const STATUS_QUERIES = ['pbxx/int', 'pbxx/spd', 'pbxx/cue', 'pbxx/ac']

const percent = (value) => number(value, (n) => Math.round(n))
// "All playbacks" messages use fractions, so convert them to match the single playback messages
const fraction = (value) => number(value, (n) => Math.round(n * 100))
const flag = (value) => number(value, (n) => n !== 0)
// An inactive playback has cue "-" in "all" messages, and 256 in single ones
const cue = (value) => (value === '-' ? '-' : number(value, (n) => (n >= 1 && n <= CUE_COUNT ? n : '-')))

function number(value, convert) {
	const parsed = value.trim() === '' ? NaN : Number(value)
	return Number.isFinite(parsed) ? convert(parsed) : undefined
}

const SINGLE = {
	in: ['intensity', percent],
	int: ['intensity', fraction],
	sp: ['speed', percent],
	spd: ['speed', fraction],
	bu: ['button', flag],
	ac: ['active', flag],
	cue: ['cue', cue],
}
const ALL = {
	intensity: ['intensity', fraction],
	speed: ['speed', fraction],
	bu: ['button', flag],
	ac: ['active', flag],
	cue: ['cue', cue],
}

/**
 * Read a message from the LPU. Returns the changes it reports: { property, index, value } for a playback,
 * or { property: 'blackout', value }. Anything not understood is left out.
 */
export function parseMessage(message) {
	const changes = []
	for (const line of message.split(/[\r\n\0]+/)) {
		const [, path, value] = /^\s*([^=\s]+)\s*=\s*(.*?)\s*$/.exec(line) ?? []
		if (path === undefined) continue

		if (path === 'blackout') {
			add(changes, 'blackout', undefined, flag(value))
			continue
		}
		const all = /^pbxx\/all\/(\w+)$/.exec(path)
		if (all && Object.hasOwn(ALL, all[1])) {
			const [property, convert] = ALL[all[1]]
			const values = value.replace(/^\[|\]$/g, '').split(',')
			values.slice(0, PLAYBACK_COUNT).forEach((item, i) => add(changes, property, i + 1, convert(item.trim())))
			continue
		}
		const single = /^pb(\d+)\/(\w+)$/.exec(path)
		if (single && Object.hasOwn(SINGLE, single[2])) {
			const index = Number(single[1])
			if (index < 1 || index > PLAYBACK_COUNT) continue
			const [property, convert] = SINGLE[single[2]]
			add(changes, property, index, convert(value))
		}
	}
	return changes
}

function add(changes, property, index, value) {
	if (value !== undefined) changes.push({ property, index, value })
}
