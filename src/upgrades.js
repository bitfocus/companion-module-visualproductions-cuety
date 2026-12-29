import { DEFAULT_PORT } from './config.js'
import { STYLES } from './feedbacks.js'

// Companion counts how many of these have run, so only ever append to this list
export const UpgradeScripts = [
	// 2.0.0: the port was text, and the feedbacks had their colours as options.
	// The ready-made speed buttons saved their amount in the wrong option.
	(_context, { config, actions, feedbacks }) => {
		const result = { updatedConfig: null, updatedActions: [], updatedFeedbacks: [] }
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
			const defaults = STYLES[feedback.feedbackId]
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
]
