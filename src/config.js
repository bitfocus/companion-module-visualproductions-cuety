export const DEFAULT_PORT = 7000

export function getConfigFields() {
	return [
		{
			type: 'textinput',
			id: 'host',
			label: 'Address of the device',
			width: 8,
			default: '',
			minLength: 1,
		},
		{
			type: 'number',
			id: 'port',
			label: 'UDP port',
			width: 4,
			default: DEFAULT_PORT,
			min: 1,
			max: 65535,
		},
		{
			type: 'checkbox',
			id: 'poll',
			label: 'Ask for the active cues and other values every second',
			width: 12,
			default: true,
		},
	]
}
