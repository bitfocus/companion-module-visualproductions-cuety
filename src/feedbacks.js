import { combineRgb } from '@companion-module/base'
import { playbackOption } from './actions.js'

const WHITE = combineRgb(255, 255, 255)

export const STYLES = {
	blackout_mode: { color: WHITE, bgcolor: combineRgb(100, 255, 0) },
	playback_button: { color: WHITE, bgcolor: combineRgb(125, 125, 125) },
	playback_active: { color: WHITE, bgcolor: combineRgb(219, 126, 68) },
}

export function getFeedbacks(instance) {
	return {
		blackout_mode: {
			type: 'boolean',
			name: 'Blackout is On',
			defaultStyle: STYLES.blackout_mode,
			options: [],
			callback: () => instance.device?.blackout === true,
		},
		playback_button: {
			type: 'boolean',
			name: 'Playback Button is pressed',
			defaultStyle: STYLES.playback_button,
			options: [playbackOption],
			callback: ({ options }) => instance.device?.playbacks.button[options.index] === true,
		},
		playback_active: {
			type: 'boolean',
			name: 'Playback is Active',
			defaultStyle: STYLES.playback_active,
			options: [playbackOption],
			callback: ({ options }) => instance.device?.playbacks.active[options.index] === true,
		},
	}
}
