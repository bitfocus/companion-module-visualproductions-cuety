import { combineRgb } from '@companion-module/base'
import { PLAYBACK_COUNT } from './cuety.js'
import { STYLES } from './feedbacks.js'

const playback = { isExpression: true, value: '$(local:playback)' }

export function getPresets(label) {
	const button = (name, text, actions, feedbacks, localVariables = []) => ({
		type: 'simple',
		name,
		style: { text, size: 14, color: combineRgb(255, 255, 255), bgcolor: combineRgb(0, 0, 0) },
		steps: [{ up: [], ...actions }],
		feedbacks,
		localVariables,
	})
	const playbackButton = (name, text, actions, feedbackIds) =>
		button(
			name,
			text,
			actions,
			feedbackIds.map((feedbackId) => ({ feedbackId, options: { index: playback }, style: STYLES[feedbackId] })),
			[{ variableType: 'simple', variableName: 'playback', startupValue: 1 }],
		)
	const step = (name, short, actionId, option, amount) =>
		playbackButton(
			name,
			`PB $(local:playback):\\n${short}:\\n$(${label}:playback_${option}_$(local:playback))`,
			{ down: [{ actionId, options: { index: playback, [option]: amount } }] },
			['playback_active'],
		)

	const playbackPresets = {
		go: playbackButton(
			'GO/STOP',
			`PB $(local:playback)\\nGO/STOP\\nCue: $(${label}:playback_cue_$(local:playback))`,
			{
				down: [{ actionId: 'control_playback_button_on', options: { index: playback } }],
				up: [{ actionId: 'control_playback_button_off', options: { index: playback } }],
			},
			['playback_button', 'playback_active'],
		),
		intensityUp: step('Increment Playback Intensity', 'Inc Intensity', 'increment_intensity', 'intensity', 10),
		intensityDown: step('Decrement Playback Intensity', 'Dec Intensity', 'decrement_intensity', 'intensity', 10),
		speedUp: step('Increment Playback Speed', 'Inc Speed', 'increment_speed', 'speed', 1),
		speedDown: step('Decrement Playback Speed', 'Dec Speed', 'decrement_speed', 'speed', 1),
	}
	const templateValues = Array.from({ length: PLAYBACK_COUNT }, (_, i) => ({ name: `Playback ${i + 1}`, value: i + 1 }))

	return {
		presets: {
			blackout: button(
				'Toggle Blackout Mode On/Off',
				'Blackout',
				{ down: [{ actionId: 'toggle_blackout', options: {} }] },
				[{ feedbackId: 'blackout_mode', options: {}, style: STYLES.blackout_mode }],
			),
			...playbackPresets,
		},
		structure: [
			{ id: 'blackout', name: 'Blackout', definitions: ['blackout'] },
			{
				id: 'playbacks',
				name: 'Playbacks',
				definitions: Object.entries(playbackPresets).map(([presetId, { name }]) => ({
					id: presetId,
					name,
					type: 'template',
					presetId,
					templateVariableName: 'playback',
					templateValues,
				})),
			},
		],
	}
}
