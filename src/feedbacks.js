import { combineRgb } from '@companion-module/base'
import { playbackOption } from './options.js'
import { variableId } from './variables.js'

const white = combineRgb(255, 255, 255)

export function setupFeedbacks(instance) {
	const isOn = (property) => (feedback) => instance.state[variableId(property, Number(feedback.options.index))] === true

	instance.setFeedbackDefinitions({
		blackout_mode: {
			type: 'boolean',
			name: 'Blackout is On',
			description: 'True when the LPU is in blackout mode',
			defaultStyle: { color: white, bgcolor: combineRgb(100, 255, 0) },
			options: [],
			callback: isOn('blackout'),
		},
		playback_button: {
			type: 'boolean',
			name: 'Playback Button is Pressed',
			description: 'True while the button of the playback is pressed',
			defaultStyle: { color: white, bgcolor: combineRgb(125, 125, 125) },
			options: [playbackOption()],
			callback: isOn('button'),
		},
		playback_active: {
			type: 'boolean',
			name: 'Playback is Active',
			description: 'True while the playback is running',
			defaultStyle: { color: white, bgcolor: combineRgb(219, 126, 68) },
			options: [playbackOption()],
			callback: isOn('active'),
		},
	})
}
