import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseMessage } from '../src/cuety.js'
import { UpgradeScripts } from '../src/upgrades.js'

test('reads messages about one playback and about all of them', () => {
	const values = (message) => {
		const { field, values } = parseMessage(message)
		return [field, Object.fromEntries(values)]
	}
	assert.deepEqual(values('pb03/in=0.5'), ['intensity', { 3: '0.5' }])
	assert.deepEqual(values('pb12/bu=1'), ['button', { 12: true }])
	assert.deepEqual(values('pbxx/all/ac=[0,1,0]'), ['active', { 1: false, 2: true, 3: false }])
	assert.deepEqual(values('pbxx/all/bu=[0,1]'), ['button', { 1: false, 2: true }])
	assert.deepEqual(parseMessage('blackout=1'), { blackout: true })
	for (const message of ['hello', 'pb65/in=1', 'pb00/in=1', 'pb01/xyz=1', 'pb'])
		assert.equal(parseMessage(message), undefined)
})

test('saved settings, colours and speed buttons are converted', () => {
	const value = (v) => ({ isExpression: false, value: v })
	const result = UpgradeScripts[0](
		{ currentConfig: {} },
		{
			config: { host: '10.0.0.1', port: '7001', poll: true },
			actions: [
				{ id: 'a', controlId: 'c', actionId: 'increment_speed', options: { index: value(2), intensity: value(1) } },
				{ id: 'b', controlId: 'c', actionId: 'increment_intensity', options: { index: value(2), intensity: value(1) } },
			],
			feedbacks: [
				{
					id: 'f',
					controlId: 'c',
					feedbackId: 'playback_active',
					options: { index: value(2), fg: value(1), bg: value(2) },
				},
				{ id: 'g', controlId: 'c', feedbackId: 'blackout_mode', options: {} },
			],
		},
	)
	assert.equal(result.updatedConfig.port, 7001)
	assert.deepEqual(
		result.updatedActions.map(({ id, options }) => [id, options]),
		[['a', { index: value(2), speed: value(1) }]],
	)
	const [active, blackout] = result.updatedFeedbacks
	assert.deepEqual([active.options, active.style], [{ index: value(2) }, { color: 1, bgcolor: 2 }])
	assert.deepEqual(blackout.style, { color: 0xffffff, bgcolor: 0x64ff00 })
})
