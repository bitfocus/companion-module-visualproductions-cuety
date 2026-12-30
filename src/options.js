import { GO_MODES, REPEATS } from './app-protocol.js'
import { CUE_COUNT, PLAYBACK_COUNT } from './protocol.js'

/** The playback number, used by most actions and feedbacks */
export function playbackOption() {
	return {
		type: 'number',
		label: 'Playback',
		id: 'index',
		min: 1,
		max: PLAYBACK_COUNT,
		default: 1,
		step: 1,
		asInteger: true,
	}
}

export function percentOption(id, label, { min, max = 100, default: value }) {
	return { type: 'number', label, id, min, max, default: value, step: 1, range: true, asInteger: true }
}

export function cueOption(id) {
	return { type: 'number', label: 'Cue', id, min: 1, max: CUE_COUNT, default: 1, step: 1, asInteger: true }
}

export const capitalized = (text) => text[0].toUpperCase() + text.slice(1)
const named = (ids) => ids.map((id) => ({ id, label: capitalized(id) }))

/** The choices for a setting that is on or off. Companion also accepts true and false for 1 and 0 */
export const SWITCH = [
	{ id: '1', label: 'On' },
	{ id: '0', label: 'Off' },
	{ id: 'toggle', label: 'Toggle' },
]

/** The settings behind the PROPS button of the Cuety app, by property */
export const SETTINGS = {
	go_mode: { name: 'Go Mode', choices: named(GO_MODES) },
	repeat: { name: 'Repeat', choices: named(REPEATS) },
	background: { name: 'Background' },
	exclusive: { name: 'Exclusive' },
}
