import { PLAYBACK_COUNT } from './cuety.js'

const FIELDS = { intensity: 'Intensity', speed: 'Speed', button: 'Button', active: 'Active', cue: 'Cue' }

export function getVariables() {
	const variables = {}
	for (let i = 1; i <= PLAYBACK_COUNT; i++)
		for (const [field, name] of Object.entries(FIELDS))
			variables[`playback_${field}_${i}`] = { name: `Playback ${i} ${name}` }
	variables.blackout_mode = { name: 'Blackout Mode' }
	return variables
}
