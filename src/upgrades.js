import { combineRgb } from '@companion-module/base'

export const DEFAULT_PORT = 7000
export const DEFAULT_LOCAL_PORT = 17000

const noChanges = () => ({ updatedConfig: null, updatedActions: [], updatedFeedbacks: [] })
const fixed = (value) => ({ isExpression: false, value })

const WHITE = combineRgb(255, 255, 255)
// The colors these feedbacks had in 2.0.0, for the ones saved without any
const VERSION_2_STYLES = {
	blackout_mode: { color: WHITE, bgcolor: combineRgb(100, 255, 0) },
	playback_button: { color: WHITE, bgcolor: combineRgb(125, 125, 125) },
	playback_active: { color: WHITE, bgcolor: combineRgb(219, 126, 68) },
}

// Never remove, change or reorder these: Companion remembers how many each saved connection and button has been through
export const upgradeScripts = [
	// 2.0.0: the port was text, and the feedbacks had their colors as options.
	// The ready-made speed buttons saved their amount in the wrong option, so they did nothing
	function (_context, { config, actions, feedbacks }) {
		const result = noChanges()
		if (typeof config?.port === 'string') {
			config.port = Number(config.port) || DEFAULT_PORT
			result.updatedConfig = config
		}
		for (const action of actions) {
			const { actionId, options } = action
			if (!['increment_speed', 'decrement_speed'].includes(actionId) || !options.intensity) continue
			options.speed ??= options.intensity
			delete options.intensity
			result.updatedActions.push(action)
		}
		for (const feedback of feedbacks) {
			const defaults = VERSION_2_STYLES[feedback.feedbackId]
			if (!defaults) continue
			const { fg, bg, ...options } = feedback.options
			feedback.style = {
				...feedback.style,
				color: fg?.value ?? defaults.color,
				bgcolor: bg?.value ?? defaults.bgcolor,
			}
			feedback.options = options
			result.updatedFeedbacks.push(feedback)
		}
		return result
	},

	// 2.1.0: there is a local port, and flash can be turned on and off
	function (_context, { config, actions }) {
		const result = noChanges()
		if (config) {
			config.port = Number(config.port) || DEFAULT_PORT
			config.localPort ??= DEFAULT_LOCAL_PORT
			config.poll = Boolean(config.poll)
			result.updatedConfig = config
		}
		for (const action of actions) {
			if (action.actionId !== 'control_playback_flash' || action.options.state !== undefined) continue
			// Older versions sent no on/off value, so keep doing that for existing buttons
			action.options.state = fixed('')
			result.updatedActions.push(action)
		}
		return result
	},
]
