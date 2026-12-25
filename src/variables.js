import { PLAYBACK_COUNT } from './protocol.js'

export const PLAYBACK_VARIABLES = {
	name: 'Name',
	state: 'State (empty, stopped, starting, running or stopping)',
	active: 'Active',
	cue: 'Current Cue',
	cues: 'Number of Cues',
	intensity: 'Intensity (%)',
	speed: 'Speed (%)',
	button: 'Button Pressed',
	go_mode: 'Go Mode (go, toggle, flash or solo)',
	repeat: 'Repeat (loop, bounce, random or off)',
	background: 'Background',
	exclusive: 'Exclusive',
}

const GENERAL_VARIABLES = {
	lpu_model: 'LPU Model',
	blackout_mode: 'Blackout Mode',
	active_count: 'Number of Active Playbacks',
	active_playbacks: 'Active Playback Numbers',
	active_names: 'Active Playback Names',
}

export function variableId(property, index) {
	return property === 'blackout' ? 'blackout_mode' : `playback_${property}_${index}`
}

const playbackNumbers = Array.from({ length: PLAYBACK_COUNT }, (_, i) => i + 1)

/** The variables that sum up which playbacks are active, or nothing before the LPU has reported any */
export function summary(state) {
	if (!playbackNumbers.some((i) => variableId('active', i) in state)) return {}
	const active = playbackNumbers.filter((i) => state[variableId('active', i)] === true)
	return {
		active_count: active.length,
		active_playbacks: active.join(', '),
		active_names: active.map((i) => state[variableId('name', i)] || `Playback ${i}`).join(', '),
	}
}

export function setupVariables(instance) {
	const definitions = Object.fromEntries(Object.entries(GENERAL_VARIABLES).map(([id, name]) => [id, { name }]))
	for (const i of playbackNumbers) {
		for (const [property, name] of Object.entries(PLAYBACK_VARIABLES)) {
			definitions[variableId(property, i)] = { name: `Playback ${i} ${name}` }
		}
	}
	instance.setVariableDefinitions(definitions)
	// Empty until the LPU reports a value
	instance.setVariableValues(Object.fromEntries(Object.keys(definitions).map((id) => [id, instance.state[id] ?? ''])))
}
