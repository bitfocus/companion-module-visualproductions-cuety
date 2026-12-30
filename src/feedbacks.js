import { combineRgb } from '@companion-module/base'
import { STATES } from './app-protocol.js'
import { SETTINGS, capitalized, cueOption, playbackOption } from './options.js'
import { PLAYBACK_VARIABLES, variableId } from './variables.js'

const white = combineRgb(255, 255, 255)
const orange = combineRgb(219, 126, 68)

// The feedbacks to check when a property changes. playback_value can show any of them
export const FEEDBACKS = {
	blackout: ['blackout_mode'],
	button: ['playback_button', 'playback_value'],
	active: ['playback_active', 'any_active', 'playback_value'],
	state: ['playback_state', 'playback_value'],
	cue: ['playback_cue', 'playback_value'],
	...Object.fromEntries(Object.keys(SETTINGS).map((property) => [property, ['playback_setting', 'playback_value']])),
}

// Such as "go_mode=flash", or only "exclusive" for a setting that is on or off
const SETTING_CHOICES = Object.entries(SETTINGS).flatMap(([property, { name, choices }]) =>
	choices
		? choices.map(({ id, label }) => ({ id: `${property}=${id}`, label: `${name}: ${label}` }))
		: [{ id: property, label: `${name}: On` }],
)
export const feedbacksFor = (property) => FEEDBACKS[property] ?? ['playback_value']

export function setupFeedbacks(instance) {
	const value = (property, { options }) => instance.state[variableId(property, Number(options.index))]
	const isOn = (property) => (feedback) => value(property, feedback) === true

	instance.setFeedbackDefinitions({
		blackout_mode: {
			type: 'boolean',
			name: 'Blackout is On',
			description: 'True when the LPU is in blackout mode',
			defaultStyle: { color: white, bgcolor: combineRgb(100, 255, 0) },
			options: [],
			callback: isOn('blackout'),
		},
		any_active: {
			type: 'boolean',
			name: 'Any Playback is Active',
			description: 'True while at least one playback is running',
			defaultStyle: { color: white, bgcolor: orange },
			options: [],
			callback: () => instance.state.active_count > 0,
		},
		playback_active: {
			type: 'boolean',
			name: 'Playback is Active',
			description: 'True while the playback is running, including while it starts or stops',
			defaultStyle: { color: white, bgcolor: orange },
			options: [playbackOption()],
			callback: isOn('active'),
		},
		playback_state: {
			type: 'boolean',
			name: 'Playback State',
			description: 'True while the playback is in this state',
			defaultStyle: { color: white, bgcolor: combineRgb(130, 75, 40) },
			options: [
				playbackOption(),
				{
					type: 'dropdown',
					label: 'State',
					id: 'state',
					default: 'running',
					choices: STATES.map((id) => ({ id, label: capitalized(id) })),
				},
			],
			callback: (feedback) => value('state', feedback) === feedback.options.state,
		},
		playback_cue: {
			type: 'boolean',
			name: 'Playback is at Cue',
			description: 'True while the playback is at this cue',
			defaultStyle: { color: white, bgcolor: orange },
			options: [playbackOption(), cueOption('cue')],
			callback: (feedback) => value('cue', feedback) === Number(feedback.options.cue),
		},
		playback_button: {
			type: 'boolean',
			name: 'Playback Button is Pressed',
			description: 'True while the button of the playback is pressed',
			defaultStyle: { color: white, bgcolor: combineRgb(125, 125, 125) },
			options: [playbackOption()],
			callback: isOn('button'),
		},
		playback_setting: {
			type: 'boolean',
			name: 'Playback Setting',
			description: 'True while the playback has this setting, as shown by PROPS in the Cuety app',
			defaultStyle: { color: white, bgcolor: orange },
			options: [
				playbackOption(),
				{ type: 'dropdown', label: 'Setting', id: 'setting', default: 'go_mode=go', choices: SETTING_CHOICES },
			],
			callback: (feedback) => {
				const [property, expected] = String(feedback.options.setting).split('=')
				return value(property, feedback) === (expected ?? true)
			},
		},
		playback_value: {
			type: 'value',
			name: 'Playback Value',
			description: 'The name, level, cue or state of a playback, to use in a local variable',
			options: [
				playbackOption(),
				{
					type: 'dropdown',
					label: 'Value',
					id: 'property',
					default: 'name',
					choices: Object.entries(PLAYBACK_VARIABLES).map(([id, label]) => ({ id, label })),
				},
			],
			callback: (feedback) => value(feedback.options.property, feedback) ?? '',
		},
	})
}
