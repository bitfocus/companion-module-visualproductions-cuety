import { PLAYBACK_COUNT } from './cuety.js'

export const playbackOption = {
	type: 'number',
	id: 'index',
	label: 'Playback Index',
	default: 1,
	min: 1,
	max: PLAYBACK_COUNT,
}

const amount = (id, label, defaultValue, min, max, step = 1) => ({
	type: 'number',
	id,
	label,
	default: defaultValue,
	min,
	max,
	step,
	range: true,
})

export function getActions(instance) {
	const all = (name, command, options = []) => ({
		name,
		options,
		callback: (event) => instance.device?.send(command(event.options)),
	})
	const playback = (name, command, options = []) => ({
		name,
		options: [playbackOption, ...options],
		callback: (event) => instance.device?.sendToPlayback(event.options.index, command(event.options)),
	})
	// These two have always been sent without a leading zero
	const button = (name, on) => ({
		name,
		options: [playbackOption],
		callback: ({ options }) => instance.device?.send(`pb${options.index}/bu=${on}`),
	})
	const press = (name, duration) => ({
		name,
		options: [playbackOption],
		callback: ({ options }) => instance.device?.pressButton(options.index, duration),
	})

	return {
		set_intensity: playback('Set Playback Intensity', ({ intensity }) => `in=${intensity}`, [
			amount('intensity', 'Intensity', 50, 1, 100),
		]),
		increment_intensity: playback('Increment Playback Intensity', ({ intensity }) => `in=++${intensity}`, [
			amount('intensity', 'Intensity Increment Amount', 10, -100, 100),
		]),
		decrement_intensity: playback('Decrement Playback Intensity', ({ intensity }) => `in=--${intensity}`, [
			amount('intensity', 'Intensity Decrement Amount', 10, -100, 100),
		]),
		set_speed: playback('Set Playback Speed', ({ speed }) => `sp=${speed}`, [amount('speed', 'Speed', 10, -100, 100)]),
		increment_speed: playback('Increment Playback Speed', ({ speed }) => `sp=++${speed}`, [
			amount('speed', 'Increment Speed', 10, -100, 100),
		]),
		decrement_speed: playback('Decrement Playback Speed', ({ speed }) => `sp=--${speed}`, [
			amount('speed', 'Decrement Speed', 10, -100, 100),
		]),
		control_playback_button_on: button('Control Playback Button On', 1),
		control_playback_button_off: button('Control Playback Button Off', 0),
		control_playback_go: press('Control Playback Button (Go)', 500),
		control_playback_release: press('Control Playback Button (Release)', 1000),
		control_playback_flash: playback('Control Playback Flash', () => 'fl'),
		release_playback: playback('Release Playback', () => 're'),
		playback_goforward: playback('Playback Go Forward', () => 'go+'),
		playback_goback: playback('Playback Go Back', () => 'go-'),
		playback_jump: playback('Playback Jump', ({ value }) => `ju=${value}`, [amount('value', 'Cue', 1, 1, 48)]),
		set_all_intensity: all('Set All Intensity', ({ intensity }) => `pbxx/int=${intensity}`, [
			amount('intensity', 'Intensity', 1, 0, 1, 0.1),
		]),
		set_all_speed: all('Set All Speed', ({ speed }) => `pbxx/spd=${speed}`, [amount('speed', 'Speed', 0, -1, 1, 0.1)]),
		release_all: all('Release All Playbacks', () => 'release'),
		set_blackout: all('Set Blackout On/Off', ({ blackout }) => `blackout=${blackout}`, [
			{
				type: 'dropdown',
				id: 'blackout',
				label: 'On/Off',
				default: '1',
				choices: [
					{ id: '0', label: 'Off' },
					{ id: '1', label: 'On' },
				],
				disableAutoExpression: true,
			},
		]),
		toggle_blackout: all('Toggle Blackout On/Off', () => `blackout=${instance.device.blackout ? 0 : 1}`),
	}
}
