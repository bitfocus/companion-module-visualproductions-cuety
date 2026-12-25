import { combineRgb } from '@companion-module/base'
import { PLAYBACK_COUNT } from './protocol.js'

const white = combineRgb(255, 255, 255)
const black = combineRgb(0, 0, 0)
const green = combineRgb(100, 255, 0)
const gray = combineRgb(125, 125, 125)
const orange = combineRgb(219, 126, 68)

// The playback number of a template button, filled in by Companion for each button
const index = { isExpression: true, value: '$(local:playback)' }

const activeFeedback = {
	feedbackId: 'playback_active',
	options: { index },
	style: { color: white, bgcolor: orange },
}

export function setupPresets(instance) {
	// Variables are referenced through the connection's label, e.g. $(cuety:blackout_mode)
	const v = (variable) => `$(${instance.label}:playback_${variable}_$(local:playback))`
	const style = (text) => ({ text, size: '14', color: white, bgcolor: black })
	const action = (actionId, options = {}) => ({ actionId, options: { index, ...options } })
	const playbackPreset = (name, text, down, up = [], feedbacks = [activeFeedback]) => ({
		type: 'simple',
		name,
		style: style(text),
		localVariables: [{ variableType: 'simple', variableName: 'playback', startupValue: 1 }],
		steps: [{ down, up }],
		feedbacks,
	})

	const playbackPresets = {
		playback_go: playbackPreset(
			'Go/Stop (hold to release)',
			`PB $(local:playback)\\nGO/STOP\\nCue: ${v('cue')}`,
			[action('control_playback_button_on')],
			[action('control_playback_button_off')],
			[{ feedbackId: 'playback_button', options: { index }, style: { color: white, bgcolor: gray } }, activeFeedback],
		),
		playback_flash: playbackPreset(
			'Flash while held',
			'PB $(local:playback)\\nFlash',
			[action('control_playback_flash', { state: '1' })],
			[action('control_playback_flash', { state: '0' })],
		),
		playback_release: playbackPreset('Release', 'PB $(local:playback)\\nRelease', [action('release_playback')]),
		playback_back: playbackPreset('Previous cue', `PB $(local:playback)\\nBack\\nCue: ${v('cue')}`, [
			action('playback_goback'),
		]),
		playback_forward: playbackPreset('Next cue', `PB $(local:playback)\\nNext\\nCue: ${v('cue')}`, [
			action('playback_goforward'),
		]),
		intensity_up: playbackPreset('Increase intensity', `PB $(local:playback)\\nInt +\\n${v('intensity')}%`, [
			action('increment_intensity', { intensity: 10 }),
		]),
		intensity_down: playbackPreset('Decrease intensity', `PB $(local:playback)\\nInt -\\n${v('intensity')}%`, [
			action('decrement_intensity', { intensity: 10 }),
		]),
		speed_up: playbackPreset('Increase speed', `PB $(local:playback)\\nSpeed +\\n${v('speed')}%`, [
			action('increment_speed', { speed: 10 }),
		]),
		speed_down: playbackPreset('Decrease speed', `PB $(local:playback)\\nSpeed -\\n${v('speed')}%`, [
			action('decrement_speed', { speed: 10 }),
		]),
	}

	const presets = {
		...playbackPresets,
		blackout: {
			type: 'simple',
			name: 'Toggle Blackout',
			style: style('Blackout'),
			steps: [{ down: [{ actionId: 'toggle_blackout', options: {} }], up: [] }],
			feedbacks: [{ feedbackId: 'blackout_mode', options: {}, style: { color: white, bgcolor: green } }],
		},
		release_all: {
			type: 'simple',
			name: 'Release All Playbacks',
			style: style('Release\\nAll'),
			steps: [{ down: [{ actionId: 'release_all', options: {} }], up: [] }],
			feedbacks: [],
		},
	}

	const templateValues = Array.from({ length: PLAYBACK_COUNT }, (_, i) => ({ name: `Playback ${i + 1}`, value: i + 1 }))
	const group = (presetId) => ({
		id: `${presetId}_buttons`,
		type: 'template',
		name: playbackPresets[presetId].name,
		presetId,
		templateVariableName: 'playback',
		templateValues,
	})

	instance.setPresetDefinitions(
		[
			{ id: 'general', name: 'General', definitions: ['blackout', 'release_all'] },
			{
				id: 'playbacks',
				name: 'Playback Control',
				definitions: ['playback_go', 'playback_flash', 'playback_release', 'playback_back', 'playback_forward'].map(
					group,
				),
			},
			{ id: 'intensity', name: 'Playback Intensity', definitions: ['intensity_up', 'intensity_down'].map(group) },
			{ id: 'speed', name: 'Playback Speed', definitions: ['speed_up', 'speed_down'].map(group) },
		],
		presets,
	)
}
