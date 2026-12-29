import { InstanceBase } from '@companion-module/base'
import { getActions } from './actions.js'
import { DEFAULT_PORT, getConfigFields } from './config.js'
import { Cuety } from './cuety.js'
import { getFeedbacks } from './feedbacks.js'
import { getPresets } from './presets.js'
import { UpgradeScripts } from './upgrades.js'
import { getVariables } from './variables.js'

export { UpgradeScripts }

export default class CuetyInstance extends InstanceBase {
	/** @type {Cuety | undefined} */
	device

	async init(config) {
		this.setActionDefinitions(getActions(this))
		this.setFeedbackDefinitions(getFeedbacks(this))
		this.setVariableDefinitions(getVariables())
		await this.configUpdated(config)
	}

	async configUpdated(config) {
		await this.destroy()
		const { structure, presets } = getPresets(this.label)
		this.setPresetDefinitions(structure, presets)
		this.setVariableValues(Object.fromEntries(Object.keys(getVariables()).map((id) => [id, ''])))
		this.device = new Cuety(
			{ host: config.host, port: config.port || DEFAULT_PORT, poll: config.poll },
			{
				onStatus: (status, message) => this.updateStatus(status, message),
				onLog: (level, message) => this.log(level, message),
				onBlackout: () => {
					this.setVariableValues({ blackout_mode: this.device.blackout })
					this.checkFeedbacks('blackout_mode')
				},
				onPlaybacks: (field, changed) => {
					this.setVariableValues(
						Object.fromEntries(changed.map(([playback, value]) => [`playback_${field}_${playback}`, value])),
					)
					if (field === 'button' || field === 'active') this.checkFeedbacks(`playback_${field}`)
				},
			},
		)
		this.checkFeedbacks('blackout_mode', 'playback_button', 'playback_active')
	}

	async destroy() {
		this.device?.destroy()
		this.device = undefined
	}

	getConfigFields() {
		return getConfigFields()
	}
}
