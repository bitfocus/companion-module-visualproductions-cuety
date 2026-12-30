import { combineRgb } from '@companion-module/base'
import { isAvailable } from './actions.js'
import { SETTINGS } from './options.js'
import { CUE_COUNT, PLAYBACK_COUNT } from './protocol.js'
import { variableId } from './variables.js'

const white = combineRgb(255, 255, 255)
const black = combineRgb(0, 0, 0)
const green = combineRgb(100, 255, 0)
const gray = combineRgb(125, 125, 125)
const darkGray = combineRgb(90, 90, 90)
const orange = combineRgb(219, 126, 68)
const darkOrange = combineRgb(130, 75, 40)

// These are filled in by Companion for each button made from a template
const index = { isExpression: true, value: '$(local:playback)' }
const cue = { isExpression: true, value: '$(local:cue)' }
const local = (variableName) => ({ variableType: 'simple', variableName, startupValue: 1 })

const inState = (state, style) => ({ feedbackId: 'playback_state', options: { index, state }, style })
// Later ones win, so these go from general to specific
const playbackFeedbacks = [
	inState('empty', { color: darkGray }),
	{ feedbackId: 'playback_active', options: { index }, style: { color: white, bgcolor: orange } },
	inState('starting', { color: white, bgcolor: darkOrange }),
	inState('stopping', { color: white, bgcolor: darkOrange }),
]
const pressedFeedback = { feedbackId: 'playback_button', options: { index }, style: { color: white, bgcolor: gray } }

// Names can be long, so let Companion choose a size that fits
const style = (text, size = 'auto') => ({ text, size, color: white, bgcolor: black })
const action = (actionId, options = {}) => ({ actionId, options: { index, ...options } })

export function setupPresets(instance) {
	// Variables are referenced through the connection's label, e.g. $(cuety:blackout_mode)
	const general = (variable) => `$(${instance.label}:${variable})`
	const v = (variable) => general(`playback_${variable}_$(local:playback)`)

	// Not every playback has a name
	const title = `$(local:playback) ${v('name')}`

	const playbackPreset = (name, text, down, { up = [], feedbacks = playbackFeedbacks, ...step } = {}) => ({
		type: 'simple',
		name,
		style: style(text),
		localVariables: [local('playback')],
		steps: [{ down, up, ...step }],
		feedbacks,
	})
	const intensity = (value) => [action('set_intensity', { intensity: value })]
	const speed = (value) => [action('set_speed', { speed: value })]

	const playbackPresets = {
		playback_go: playbackPreset('Go (hold to release)', title, [action('control_playback_button_on')], {
			up: [action('control_playback_button_off')],
			feedbacks: [...playbackFeedbacks, pressedFeedback],
		}),
		playback_toggle: playbackPreset('Start or release', `${title}\\nON/OFF`, [action('playback_toggle')]),
		playback_flash: playbackPreset(
			'Flash while held',
			`${title}\\nFLASH`,
			[action('control_playback_flash', { state: '1' })],
			{ up: [action('control_playback_flash', { state: '0' })] },
		),
		playback_release: playbackPreset('Release', `${title}\\nRELEASE`, [action('release_playback')]),
		playback_status: playbackPreset(
			'Show the state, without doing anything',
			`${title}\\n${v('state')}\\nCue ${v('cue')}/${v('cues')}\\n${v('intensity')}%`,
			[],
		),
		playback_forward: playbackPreset('Next cue', `${title}\\nNEXT\\nCue ${v('cue')}/${v('cues')}`, [
			action('playback_goforward'),
		]),
		playback_back: playbackPreset('Previous cue', `${title}\\nBACK\\nCue ${v('cue')}/${v('cues')}`, [
			action('playback_goback'),
		]),
		intensity_knob: playbackPreset(
			'Intensity knob (press for full)',
			`${title}\\nINT\\n${v('intensity')}%`,
			intensity(100),
			{
				rotate_left: [action('decrement_intensity', { intensity: 5 })],
				rotate_right: [action('increment_intensity', { intensity: 5 })],
			},
		),
		intensity_up: playbackPreset('Increase intensity', `${title}\\nINT +\\n${v('intensity')}%`, [
			action('increment_intensity', { intensity: 10 }),
		]),
		intensity_down: playbackPreset('Decrease intensity', `${title}\\nINT -\\n${v('intensity')}%`, [
			action('decrement_intensity', { intensity: 10 }),
		]),
		intensity_full: playbackPreset('Full intensity', `${title}\\nFULL\\n${v('intensity')}%`, intensity(100)),
		intensity_half: playbackPreset('Half intensity', `${title}\\nHALF\\n${v('intensity')}%`, intensity(50)),
		intensity_zero: playbackPreset('Zero intensity', `${title}\\nZERO\\n${v('intensity')}%`, intensity(0)),
		speed_knob: playbackPreset('Speed knob (press for normal)', `${title}\\nSPEED\\n${v('speed')}%`, speed(0), {
			// The Cuety app rounds speeds to 10%, and sends that back to the LPU when it is open
			rotate_left: [action('decrement_speed', { speed: 10 })],
			rotate_right: [action('increment_speed', { speed: 10 })],
		}),
		speed_up: playbackPreset('Increase speed', `${title}\\nSPEED +\\n${v('speed')}%`, [
			action('increment_speed', { speed: 10 }),
		]),
		speed_down: playbackPreset('Decrease speed', `${title}\\nSPEED -\\n${v('speed')}%`, [
			action('decrement_speed', { speed: 10 }),
		]),
		speed_normal: playbackPreset('Normal speed', `${title}\\nNORMAL\\n${v('speed')}%`, speed(0)),
	}

	const settingPresets = {}
	const settingPreset = (id, property, value, setting, name, label) => {
		settingPresets[id] = playbackPreset(name, `${title}\\n${label}`, [action(`set_${property}`, { value })], {
			feedbacks: [
				{ feedbackId: 'playback_setting', options: { index, setting }, style: { color: white, bgcolor: orange } },
			],
		})
	}
	for (const [property, { name, choices }] of Object.entries(SETTINGS)) {
		if (!choices)
			settingPreset(`set_${property}`, property, 'toggle', property, `${name} on or off`, name.toUpperCase())
		for (const { id, label } of choices ?? []) {
			const text = `${name}: ${label}`
			settingPreset(`set_${property}_${id}`, property, id, `${property}=${id}`, text, text.toUpperCase())
		}
	}

	const simple = (name, text, actions, feedbacks = []) => ({
		type: 'simple',
		name,
		style: style(text, '14'),
		steps: [{ down: actions, up: [] }],
		feedbacks,
	})
	const blackoutFeedback = { feedbackId: 'blackout_mode', options: {}, style: { color: white, bgcolor: green } }
	const anyActive = { feedbackId: 'any_active', options: {}, style: { color: white, bgcolor: orange } }
	const setAll = (id, option, value) => [{ actionId: id, options: { [option]: value } }]

	const presets = {
		...playbackPresets,
		...settingPresets,
		cue_jump: {
			type: 'simple',
			name: 'Jump to cue',
			notes: 'Set the local variable "playback" to the playback to control',
			style: style(`${title}\\nCUE $(local:cue)`),
			localVariables: [local('playback'), local('cue')],
			steps: [{ down: [action('playback_jump', { value: cue })], up: [] }],
			feedbacks: [{ feedbackId: 'playback_cue', options: { index, cue }, style: { color: white, bgcolor: orange } }],
		},
		blackout: simple('Toggle Blackout', 'Blackout', [{ actionId: 'toggle_blackout', options: {} }], [blackoutFeedback]),
		blackout_on: simple('Blackout On', 'Blackout\\nON', setAll('set_blackout', 'blackout', '1'), [blackoutFeedback]),
		blackout_off: simple('Blackout Off', 'Blackout\\nOFF', setAll('set_blackout', 'blackout', '0'), [
			{ ...blackoutFeedback, isInverted: true },
		]),
		release_all: simple(
			'Release All Playbacks',
			`Release\\nAll (${general('active_count')})`,
			[{ actionId: 'release_all', options: {} }],
			[anyActive],
		),
		active: {
			...simple('Show which playbacks are active', '', [], [anyActive]),
			style: style(`Active:\\n${general('active_names')}`),
		},
		all_full: simple('All playbacks to full', 'ALL\\nFULL', setAll('set_all_intensity', 'intensity', 1)),
		all_half: simple('All playbacks to half', 'ALL\\nHALF', setAll('set_all_intensity', 'intensity', 0.5)),
		all_normal_speed: simple('All playbacks to normal speed', 'ALL\\nSPEED 0', setAll('set_all_speed', 'speed', 0)),
	}
	// Leave out what this model can't do
	for (const [id, { steps }] of Object.entries(presets)) {
		if (!steps[0].down.every(({ actionId }) => isAvailable(instance, actionId))) delete presets[id]
	}

	const values = (count, name) => Array.from({ length: count }, (_, i) => ({ name: name(i + 1), value: i + 1 }))
	const templateValues = values(PLAYBACK_COUNT, (i) => {
		const name = instance.state[variableId('name', i)]
		return name ? `${i}: ${name}` : `Playback ${i}`
	})
	const group = (presetId) => ({
		id: `${presetId}_buttons`,
		type: 'template',
		name: presets[presetId].name,
		presetId,
		templateVariableName: 'playback',
		templateValues,
	})
	const cues = {
		id: 'cue_jump_buttons',
		type: 'template',
		name: 'Jump to cue',
		description: 'For playback 1. Change the local variable "playback" on the button for another one',
		presetId: 'cue_jump',
		templateVariableName: 'cue',
		templateValues: values(CUE_COUNT, (i) => `Cue ${i}`),
	}
	const available = (...ids) => ids.filter((id) => presets[id])
	const section = (id, name, ...ids) => ({ id, name, definitions: available(...ids).map(group) })

	const sections = [
		{
			id: 'general',
			name: 'General',
			definitions: available(
				'blackout',
				'blackout_on',
				'blackout_off',
				'release_all',
				'active',
				'all_full',
				'all_half',
				'all_normal_speed',
			),
		},
		section(
			'playbacks',
			'Playback Control',
			'playback_go',
			'playback_toggle',
			'playback_flash',
			'playback_release',
			'playback_status',
		),
		section(
			'intensity',
			'Playback Intensity',
			'intensity_knob',
			'intensity_up',
			'intensity_down',
			'intensity_full',
			'intensity_half',
			'intensity_zero',
		),
		section('speed', 'Playback Speed', 'speed_knob', 'speed_up', 'speed_down', 'speed_normal'),
		section('settings', 'Playback Settings', ...Object.keys(settingPresets)),
	]
	const steps = section('cues', 'Playback Cues', 'playback_forward', 'playback_back')
	if (presets.cue_jump) steps.definitions.push(cues)
	sections.splice(2, 0, steps)
	instance.setPresetDefinitions(sections, presets)
}
