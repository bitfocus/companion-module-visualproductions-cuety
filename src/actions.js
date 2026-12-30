import { LPU1 } from './connection.js'
import { SETTINGS, SWITCH, cueOption, percentOption, playbackOption } from './options.js'

// How long to hold a playback's button: a short press is Go, a long one releases the playback.
// Go only happens when the button is let go, so don't make it wait
export const SHORT_PRESS = 100
// The LPU counts 1 second, so hold it a little longer
const LONG_PRESS = 1250

// The protocol of the Cuety app doesn't seem to have these
const LPU2_ONLY = ['playback_goback', 'playback_jump', 'set_all_intensity', 'set_all_speed']

export const isAvailable = (instance, actionId) => instance.model !== LPU1 || !LPU2_ONLY.includes(actionId)

export function setupActions(instance) {
	const { commands } = instance
	// An action on one playback that sends a single command
	const playbackAction = (name, command, options = []) => ({
		name,
		options: [playbackOption(), ...options],
		callback: ({ options }) => {
			const playback = Number(options.index)
			const message = command(playback, options)
			if (message !== undefined) instance.send(message, { playback })
		},
	})
	const levelAction = (name, property, option) => ({
		name,
		options: [playbackOption(), option],
		callback: ({ options }) => instance.setLevel(property, Number(options.index), options[property]),
	})
	const stepAction = (name, property, direction, command, option) => ({
		name,
		options: [playbackOption(), option],
		callback: ({ options }) => {
			const index = Number(options.index)
			// Only the LPU-2 can do the sum itself
			if (instance.model === LPU1) instance.stepLevel(property, index, direction * options[property])
			else instance.send(command(index, options[property]), { playback: index })
		},
	})

	const settingAction = (property) => {
		const { name, choices } = SETTINGS[property]
		return {
			name: `Set Playback ${name}`,
			description: 'Changes the setting in the LPU, as PROPS in the Cuety app does',
			options: [
				playbackOption(),
				{
					type: 'dropdown',
					label: name,
					id: 'value',
					default: choices ? choices[0].id : 'toggle',
					choices: choices ?? SWITCH,
				},
			],
			callback: ({ options }) => instance.setSetting(property, Number(options.index), options.value),
		}
	}

	const definitions = {
		...Object.fromEntries(Object.keys(SETTINGS).map((property) => [`set_${property}`, settingAction(property)])),
		set_intensity: levelAction(
			'Set Playback Intensity',
			'intensity',
			percentOption('intensity', 'Intensity (%)', { min: 0, default: 50 }),
		),
		increment_intensity: stepAction(
			'Increase Playback Intensity',
			'intensity',
			1,
			commands.increaseIntensity,
			percentOption('intensity', 'Increase by (%)', { min: -100, default: 10 }),
		),
		decrement_intensity: stepAction(
			'Decrease Playback Intensity',
			'intensity',
			-1,
			commands.decreaseIntensity,
			percentOption('intensity', 'Decrease by (%)', { min: -100, default: 10 }),
		),
		set_speed: levelAction(
			'Set Playback Speed',
			'speed',
			percentOption('speed', 'Speed (%)', { min: -100, default: 10 }),
		),
		increment_speed: stepAction(
			'Increase Playback Speed',
			'speed',
			1,
			commands.increaseSpeed,
			percentOption('speed', 'Increase by (%)', { min: -100, default: 10 }),
		),
		decrement_speed: stepAction(
			'Decrease Playback Speed',
			'speed',
			-1,
			commands.decreaseSpeed,
			percentOption('speed', 'Decrease by (%)', { min: -100, default: 10 }),
		),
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
		playback_toggle: {
			name: 'Start or Release Playback',
			description:
				'Releases the playback when it is active, and starts it otherwise. Can not start it in Go Mode Flash or Solo',
			options: [playbackOption()],
			callback: ({ options }) => instance.togglePlayback(Number(options.index)),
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
					{ id: '', label: 'No value (as in older versions, does nothing)' },
				],
			},
		]),
		release_playback: playbackAction('Release Playback', commands.release),
		playback_goforward: {
			name: 'Playback Go Forward',
			options: [playbackOption()],
			callback: ({ options }) => instance.goForward(Number(options.index)),
		},
		playback_goback: playbackAction('Playback Go Back', commands.goBack),
		playback_jump: playbackAction('Playback Jump to Cue', (i, o) => commands.jump(i, o.value), [cueOption('value')]),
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
			callback: ({ options }) => instance.send(commands.setAllIntensity(options.intensity), { afterLevels: true }),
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
			callback: ({ options }) => instance.send(commands.setAllSpeed(options.speed), { afterLevels: true }),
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
	}
	instance.setActionDefinitions(
		Object.fromEntries(Object.entries(definitions).filter(([actionId]) => isAvailable(instance, actionId))),
	)
}
