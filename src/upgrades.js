import { CreateConvertToBooleanFeedbackUpgradeScript } from '@companion-module/base'

export const DEFAULT_LOCAL_PORT = 17000

const noChanges = () => ({ updatedConfig: null, updatedActions: [], updatedFeedbacks: [] })
const fixed = (value) => ({ isExpression: false, value })

const colorsToStyle = CreateConvertToBooleanFeedbackUpgradeScript({
	blackout_mode: true,
	playback_button: true,
	playback_active: true,
})

// Never remove or reorder these: Companion remembers how many each saved connection has been through
export const upgradeScripts = [
	// Version 1 saved the colors as options of each feedback
	function (context, props) {
		const result = colorsToStyle(context, props)
		// The helper moves each option as it was saved, but a style takes the value itself
		for (const { style } of result.updatedFeedbacks) {
			for (const key in style) style[key] = style[key]?.value ?? style[key]
		}
		return result
	},

	// Version 1 saved the port as text, and had no local port
	function (_context, props) {
		const result = noChanges()
		const config = props.config
		if (config) {
			config.port = Number(config.port) || 7000
			config.localPort ??= DEFAULT_LOCAL_PORT
			config.poll = Boolean(config.poll)
			result.updatedConfig = config
		}
		return result
	},

	function (_context, props) {
		const result = noChanges()
		for (const action of props.actions) {
			const { actionId, options } = action
			if ((actionId === 'increment_speed' || actionId === 'decrement_speed') && options.speed === undefined) {
				// The version 1 presets saved the amount under the wrong name, so these buttons did nothing
				options.speed = options.intensity ?? fixed(1)
				delete options.intensity
			} else if (actionId === 'control_playback_flash' && options.state === undefined) {
				// Version 1 sent no on/off value, so keep doing that for existing buttons
				options.state = fixed('')
			} else {
				continue
			}
			result.updatedActions.push(action)
		}
		return result
	},
]
