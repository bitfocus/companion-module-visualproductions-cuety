import { PLAYBACK_COUNT } from './protocol.js'

const PLAYBACK_VARIABLES = {
	intensity: 'Intensity (%)',
	speed: 'Speed (%)',
	button: 'Button Pressed',
	active: 'Active',
	cue: 'Current Cue',
}

export function variableId(property, index) {
	return property === 'blackout' ? 'blackout_mode' : `playback_${property}_${index}`
}

export function setupVariables(instance) {
	const definitions = { blackout_mode: { name: 'Blackout Mode' } }
	for (let i = 1; i <= PLAYBACK_COUNT; i++) {
		for (const [property, name] of Object.entries(PLAYBACK_VARIABLES)) {
			definitions[variableId(property, i)] = { name: `Playback ${i} ${name}` }
		}
	}
	instance.setVariableDefinitions(definitions)
	// Empty until the LPU reports a value
	instance.setVariableValues(Object.fromEntries(Object.keys(definitions).map((id) => [id, instance.state[id] ?? ''])))
}
