import { percentOption, playbackOption } from './options.js'
import { CUE_COUNT, commands } from './protocol.js'

// How long to hold a playback's button: a short press is Go, a long one releases the playback
const SHORT_PRESS = 500
const LONG_PRESS = 1000

export function setupActions(instance) {
	// An action on one playback that sends a single command
	const playbackAction = (name, command, options = []) => ({
		name,
		options: [playbackOption(), ...options],
		callback: ({ options }) => instance.send(command(Number(options.index), options)),
	})

	instance.setActionDefinitions({
		set_intensity: playbackAction('Set Playback Intensity', (i, o) => commands.setIntensity(i, o.intensity), [
			percentOption('intensity', 'Intensity (%)', { min: 0, default: 50 }),
		]),
		increment_intensity: playbackAction(
			'Increase Playback Intensity',
			(i, o) => commands.increaseIntensity(i, o.intensity),
			[percentOption('intensity', 'Increase by (%)', { min: -100, default: 10 })],
		),
		decrement_intensity: playbackAction(
			'Decrease Playback Intensity',
			(i, o) => commands.decreaseIntensity(i, o.intensity),
			[percentOption('intensity', 'Decrease by (%)', { min: -100, default: 10 })],
		),
		set_speed: playbackAction('Set Playback Speed', (i, o) => commands.setSpeed(i, o.speed), [
			percentOption('speed', 'Speed (%)', { min: -100, default: 10 }),
		]),
		increment_speed: playbackAction('Increase Playback Speed', (i, o) => commands.increaseSpeed(i, o.speed), [
			percentOption('speed', 'Increase by (%)', { min: -100, default: 10 }),
		]),
		decrement_speed: playbackAction('Decrease Playback Speed', (i, o) => commands.decreaseSpeed(i, o.speed), [
			percentOption('speed', 'Decrease by (%)', { min: -100, default: 10 }),
		]),
		control_playback_button_on: playbackAction('Playback Button: Press and Hold', (i) => commands.button(i, true)),
		control_playback_button_off: playbackAction('Playback Button: Let Go', (i) => commands.button(i, false)),
		control_playback_go: {
			name: 'Playback Button: Short Press (Go)',
			options: [playbackOption()],
			callback: ({ options }) => instance.pressButton(Number(options.index), SHORT_PRESS),
		},
		control_playback_release: {
			name: 'Playback Button: Long Press (Release)',
			options: [playbackOption()],
			callback: ({ options }) => instance.pressButton(Number(options.index), LONG_PRESS),
		},
		control_playback_flash: playbackAction('Flash Playback', (i, o) => commands.flash(i, o.state), [
			{
				type: 'dropdown',
				label: 'Flash',
				id: 'state',
				default: '1',
				choices: [
					{ id: '1', label: 'On' },
					{ id: '0', label: 'Off' },
					{ id: '', label: 'No value (as in version 1, does nothing)' },
				],
			},
		]),
		release_playback: playbackAction('Release Playback', commands.release),
		playback_goforward: playbackAction('Playback Go Forward', commands.goForward),
		playback_goback: playbackAction('Playback Go Back', commands.goBack),
		playback_jump: playbackAction('Playback Jump to Cue', (i, o) => commands.jump(i, o.value), [
			{ type: 'number', label: 'Cue', id: 'value', min: 1, max: CUE_COUNT, default: 1, step: 1, asInteger: true },
		]),
		set_all_intensity: {
			name: 'Set All Intensity',
			options: [
				{
					type: 'number',
					label: 'Intensity (0 to 1)',
					id: 'intensity',
					min: 0,
					max: 1,
					default: 1,
					step: 0.01,
					range: true,
				},
			],
			callback: ({ options }) => instance.send(commands.setAllIntensity(options.intensity)),
		},
		set_all_speed: {
			name: 'Set All Speed',
			options: [
				{
					type: 'number',
					label: 'Speed (-1 to 1)',
					id: 'speed',
					min: -1,
					max: 1,
					default: 0,
					step: 0.01,
					range: true,
				},
			],
			callback: ({ options }) => instance.send(commands.setAllSpeed(options.speed)),
		},
		release_all: {
			name: 'Release All Playbacks',
			options: [],
			callback: () => instance.send(commands.releaseAll()),
		},
		set_blackout: {
			name: 'Set Blackout On/Off',
			options: [
				{
					type: 'dropdown',
					label: 'Blackout',
					id: 'blackout',
					default: '1',
					choices: [
						{ id: '0', label: 'Off' },
						{ id: '1', label: 'On' },
					],
				},
			],
			callback: ({ options }) => instance.setBlackout(options.blackout === '1'),
		},
		toggle_blackout: {
			name: 'Toggle Blackout On/Off',
			options: [],
			callback: () => instance.setBlackout(instance.state.blackout_mode !== true),
		},
	})
}
