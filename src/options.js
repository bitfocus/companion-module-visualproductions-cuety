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
