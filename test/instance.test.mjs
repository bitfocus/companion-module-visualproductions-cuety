import { afterEach, test } from 'node:test'
import assert from 'node:assert/strict'
import dgram from 'node:dgram'
import { once } from 'node:events'
import { setTimeout as sleep } from 'node:timers/promises'
import { Module, assertDefinitionsAreValid, openPorts, startModule, waitFor } from './companion-host.mjs'
import { fakeLpu2 } from './fake-lpu2.mjs'

// Never use the real port of the Cuety app, which may be running on this computer. Nothing answers here
Module.APP.port = 9
// Fast enough for tests, in the same proportions as the real ones
const realSpacing = Module.TIMING.spacing
Object.assign(Module.TIMING, { poll: 40, heartbeat: 60, reopen: 100, spacing: 1, retry: 60 })

const cleanups = []
afterEach(async () => {
	while (cleanups.length) await cleanups.pop()()
	assert.equal(openPorts(), 0, 'the module left a port open')
})

async function freePort() {
	const socket = dgram.createSocket('udp4')
	socket.bind(0)
	await once(socket, 'listening')
	const { port } = socket.address()
	await new Promise((resolve) => socket.close(resolve))
	return port
}

async function startLpu() {
	const lpu = await fakeLpu2()
	cleanups.push(() => lpu.close())
	return lpu
}

async function start(config, options) {
	const t = await startModule({
		config: { host: '127.0.0.1', poll: true, localPort: await freePort(), ...config },
		...options,
	})
	let running = true
	t.stop = async () => {
		if (running) await t.destroy()
		running = false
		await sleep(5)
	}
	cleanups.push(t.stop)
	return t
}

async function startBoth(config, options) {
	const lpu = await startLpu()
	const t = await start({ port: lpu.port, ...config }, options)
	await waitFor(() => t.status() === 'ok', 'the connection')
	return { lpu, t }
}

const lastCommand = async (lpu, expected) =>
	waitFor(() => lpu.commands().at(-1) === expected, `${expected}, got ${lpu.commands().at(-1)}`)

test('Companion accepts every definition and preset', async () => {
	const { t } = await startBoth()
	await assertDefinitionsAreValid(t)
	assert.equal(Object.keys(t.variableDefinitions).length, 64 * 12 + 5)
})

test('presets show variables through the connection label', async () => {
	const { t } = await startBoth()
	assert.match(t.presets.playback_go.style.text, /\$\(test:playback_name_\$\(local:playback\)\)/)
	await t.instance.configUpdateAndLabel('other', t.config, {})
	assert.match(t.presets.playback_go.style.text, /\$\(other:playback_name_\$\(local:playback\)\)/)
})

test('ready-made buttons do what they say', async () => {
	const { lpu, t } = await startBoth()
	await waitFor(() => t.variables.playback_active_3 === false, 'the state')
	const press = ['pb03/bu=1', 'pb03/bu=0']
	const cases = {
		playback_go: { down: ['pb03/bu=1'], up: ['pb03/bu=0'] },
		playback_toggle: { down: press },
		playback_flash: { down: ['pb03/fl=1'], up: ['pb03/fl=0'] },
		playback_release: { down: ['pb03/re'] },
		playback_status: { down: [] },
		playback_forward: { down: ['pb03/go+'] },
		playback_back: { down: ['pb03/go-'] },
		cue_jump: { down: ['pb03/ju=2'] },
		intensity_knob: { down: ['pb03/in=100'], rotate_left: ['pb03/in=--5'], rotate_right: ['pb03/in=++5'] },
		intensity_up: { down: ['pb03/in=++10'] },
		intensity_down: { down: ['pb03/in=--10'] },
		intensity_full: { down: ['pb03/in=100'] },
		intensity_half: { down: ['pb03/in=50'] },
		intensity_zero: { down: ['pb03/in=0'] },
		speed_knob: { down: ['pb03/sp=0'], rotate_left: ['pb03/sp=--10'], rotate_right: ['pb03/sp=++10'] },
		speed_up: { down: ['pb03/sp=++10'] },
		speed_down: { down: ['pb03/sp=--10'] },
		speed_normal: { down: ['pb03/sp=0'] },
		blackout: { down: ['blackout=1'] },
		blackout_on: { down: ['blackout=1'] },
		blackout_off: { down: ['blackout=0'] },
		release_all: { down: ['release'] },
		active: { down: [] },
		all_full: { down: ['pbxx/int=1'] },
		all_half: { down: ['pbxx/int=0.5'] },
		all_normal_speed: { down: ['pbxx/spd=0'] },
	}
	// Those for the settings are tested with the protocol of the app
	const others = Object.keys(t.presets).filter((id) => !id.startsWith('set_'))
	assert.deepEqual(others.sort(), Object.keys(cases).sort())
	for (const [presetId, parts] of Object.entries(cases)) {
		for (const [part, actions] of Object.entries(t.presets[presetId].steps[0])) {
			const expected = parts[part] ?? []
			assert.ok(part in parts || actions.length === 0, `${presetId} also does something on ${part}`)
			const before = lpu.commands().length
			await t.runPreset(presetId, part, { playback: 3, cue: 2 })
			const sent = () => lpu.commands().slice(before)
			await waitFor(() => sent().length >= expected.length, `${presetId} ${part}: ${expected}, got ${sent()}`)
			assert.deepEqual(sent(), expected, `${presetId} ${part}`)
		}
	}
})

test('a new connection starts with the right settings', async () => {
	const t = await startModule({ config: {}, firstRun: true })
	cleanups.push(t.destroy)
	assert.deepEqual(t.config, { host: '', port: 7000, poll: true, localPort: 17000 })
})

test('leaves time between messages, as an LPU loses some otherwise', async () => {
	const { lpu, t } = await startBoth({ poll: false })
	const { spacing } = Module.TIMING
	Module.TIMING.spacing = realSpacing
	cleanups.push(() => (Module.TIMING.spacing = spacing))
	const start = Date.now()
	await Promise.all(Array.from({ length: 21 }, (_, i) => t.run('release_playback', { index: i + 1 })))
	await waitFor(() => lpu.commands().length === 21, 'all commands')
	assert.ok(Date.now() - start >= 20 * 10, `took ${Date.now() - start} ms`)
})

test('sends the documented command for each action', async () => {
	const { lpu, t } = await startBoth()
	const cases = [
		['set_intensity', { index: 1, intensity: 0 }, 'pb01/in=0'],
		['increment_intensity', { index: 9, intensity: 10 }, 'pb09/in=++10'],
		['decrement_intensity', { index: 10, intensity: 10 }, 'pb10/in=--10'],
		['set_speed', { index: 33, speed: -20 }, 'pb33/sp=-20'],
		['increment_speed', { index: 33, speed: 10 }, 'pb33/sp=++10'],
		['decrement_speed', { index: 33, speed: 10 }, 'pb33/sp=--10'],
		['control_playback_button_on', { index: 5 }, 'pb05/bu=1'],
		['control_playback_button_off', { index: 5 }, 'pb05/bu=0'],
		['control_playback_flash', { index: 64 }, 'pb64/fl=1'],
		['control_playback_flash', { index: 64, state: '0' }, 'pb64/fl=0'],
		['release_playback', { index: 10 }, 'pb10/re'],
		['playback_goforward', { index: 21 }, 'pb21/go+'],
		['playback_goback', { index: 21 }, 'pb21/go-'],
		['playback_jump', { index: 45, value: 17 }, 'pb45/ju=17'],
		['set_all_intensity', { intensity: 0.5 }, 'pbxx/int=0.5'],
		['set_all_speed', { speed: -0.5 }, 'pbxx/spd=-0.5'],
		['release_all', {}, 'release'],
		['set_blackout', { blackout: '1' }, 'blackout=1'],
		['set_blackout', { blackout: '0' }, 'blackout=0'],
	]
	for (const [actionId, options, expected] of cases) {
		await t.run(actionId, options)
		await lastCommand(lpu, expected)
	}
	// The rest are tested below, and the settings with the protocol of the app
	const settings = ['set_go_mode', 'set_repeat', 'set_background', 'set_exclusive']
	assert.ok(settings.every((id) => id in t.actions))
	assert.deepEqual(new Set(cases.map(([id]) => id)).size, Object.keys(t.actions).length - 4 - settings.length)
})

test('go and release press the button for different times', async () => {
	const { lpu, t } = await startBoth()
	const duration = async (actionId) => {
		lpu.received.length = 0
		await t.run(actionId, { index: 3 })
		await waitFor(() => lpu.commands().includes('pb03/bu=1'), 'the press')
		const pressed = Date.now()
		await waitFor(() => lpu.commands().includes('pb03/bu=0'), 'letting go')
		return Date.now() - pressed
	}
	const go = await duration('control_playback_go')
	const release = await duration('control_playback_release')
	assert.ok(go > 80 && go < 300, `go took ${go} ms`)
	assert.ok(release > 1150 && release < 1550, `release took ${release} ms`)
})

test('a second go finishes the first press, and stopping lets go of the button', async () => {
	const { lpu, t } = await startBoth()
	await t.run('control_playback_go', { index: 3 })
	await t.run('control_playback_go', { index: 3 })
	await waitFor(() => lpu.commands().length === 3, 'both presses')
	assert.deepEqual(lpu.commands(), ['pb03/bu=1', 'pb03/bu=0', 'pb03/bu=1'])
	await t.stop()
	await lastCommand(lpu, 'pb03/bu=0')
})

test('intensity and speed are percentages whether polled or pushed', async () => {
	const lpu = await startLpu()
	Object.assign(lpu.playbacks[0], { in: 55, sp: -20, ac: 1, cue: 4 })
	const t = await start({ port: lpu.port })
	await waitFor(() => t.variables.playback_cue_1 === 4, 'the polled state')
	assert.equal(t.variables.playback_intensity_1, 55)
	assert.equal(t.variables.playback_speed_1, -20)
	assert.equal(t.variables.playback_active_1, true)
	assert.equal(t.variables.playback_cue_2, '-')

	await t.run('set_intensity', { index: 1, intensity: 29 })
	await waitFor(() => t.variables.playback_intensity_1 === 29, 'the pushed intensity')
	await sleep(120)
	assert.equal(t.variables.playback_intensity_1, 29)
})

test('feedbacks follow the LPU', async () => {
	const { lpu, t } = await startBoth()
	const active = await t.feedback('playback_active', { index: 2 })
	const button = await t.feedback('playback_button', { index: 2 })
	const blackout = await t.feedback('blackout_mode')
	assert.deepEqual([active(), button(), blackout()], [false, false, false])
	lpu.set(2, 'ac', 1)
	lpu.set(2, 'bu', 1)
	lpu.push('blackout=1')
	await waitFor(() => active() && button() && blackout(), 'the feedbacks to turn on')
	lpu.set(2, 'ac', 0)
	await waitFor(() => !active(), 'the feedback to turn off')
	assert.equal(button(), true)
})

test('a value in a local variable follows an LPU-2', async () => {
	const { lpu, t } = await startBoth({ poll: false })
	const active = await t.feedback('playback_value', { index: 2, property: 'active' })
	const cue = await t.feedback('playback_value', { index: 2, property: 'cue' })
	lpu.set(2, 'ac', 1)
	await waitFor(() => active() === true, 'active')
	lpu.set(2, 'cue', 5)
	await waitFor(() => cue() === 5, 'the cue')
})

test('flash shows the playback running, and no cue when it stops', async () => {
	// Without polling, as that would hide a wrong cue
	const { t } = await startBoth({ poll: false })
	await t.run('control_playback_flash', { index: 3, state: '1' })
	await waitFor(() => t.variables.playback_active_3 === true && t.variables.playback_cue_3 === 1, 'the flash')
	await t.run('control_playback_flash', { index: 3, state: '0' })
	await waitFor(() => t.variables.playback_active_3 === false, 'the end of the flash')
	assert.equal(t.variables.playback_cue_3, '-')
})

test('blackout toggles even when the LPU does not report it', async () => {
	const { lpu, t } = await startBoth()
	lpu.push = () => {}
	await t.run('toggle_blackout')
	await lastCommand(lpu, 'blackout=1')
	await t.run('toggle_blackout')
	await lastCommand(lpu, 'blackout=0')
})

for (const poll of [true, false]) {
	test(`reports an LPU that goes away and comes back, with polling ${poll ? 'on' : 'off'}`, async () => {
		const { lpu, t } = await startBoth({ poll })
		lpu.online = false
		await waitFor(() => t.status() === 'connection_failure', 'the failure')
		lpu.playbacks[4].in = 80
		lpu.online = true
		await waitFor(() => t.status() === 'ok', 'the recovery')
		await waitFor(() => t.variables.playback_intensity_5 === 80, 'the state missed while away')
		// Repeated misses must not fill the log
		assert.equal(t.logs.filter(({ message }) => /No answer/.test(message)).length, 1)
	})
}

test('an LPU that never answers is not shown as connected', async () => {
	const t = await start({ port: await freePort() })
	await waitFor(() => t.status() === 'connection_failure', 'the failure')
	assert.ok(!t.statuses.some(({ status }) => status === 'ok'))
})

test('polling off stops the state queries', async () => {
	const { lpu } = await startBoth({ poll: false })
	await sleep(30)
	lpu.received.length = 0
	await sleep(200)
	assert.ok(lpu.received.length > 0)
	assert.ok(lpu.received.every((message) => message === 'hello'))
})

test('restarts and config changes keep using one of the four client places', async () => {
	const lpu = await startLpu()
	const config = { host: '127.0.0.1', port: lpu.port, localPort: await freePort(), poll: true }
	for (let i = 0; i < 6; i++) {
		const t = await start(config)
		await waitFor(() => t.status() === 'ok', 'the connection')
		await t.instance.configUpdateAndLabel('test', { ...config, poll: false }, {})
		await waitFor(() => t.statuses.filter(({ status }) => status === 'ok').length === 2, 'the reconnection')
		await t.stop()
	}
	assert.equal(lpu.clients.length, 1)
})

test('two connections can share the local port, and ignore other devices', async () => {
	const lpu = await startLpu()
	const localPort = await freePort()
	const a = await start({ port: lpu.port, localPort })
	const b = await start({ host: '127.0.0.2', port: lpu.port, localPort })
	await waitFor(() => a.status() === 'ok', 'the first connection')
	await b.receive('pb01/in=70', '127.0.0.1')
	assert.equal(b.variables.playback_intensity_1, '')
	await b.receive('pb01/in=70', '127.0.0.2')
	await waitFor(() => b.variables.playback_intensity_1 === 70, 'the second LPU')
	assert.notEqual(a.variables.playback_intensity_1, 70)
})

test('reports a local port in use, and recovers', async () => {
	const lpu = await startLpu()
	const other = dgram.createSocket('udp4')
	other.bind(0)
	await once(other, 'listening')
	const localPort = other.address().port
	const t = await start({ port: lpu.port, localPort })
	await waitFor(() => t.status() === 'connection_failure', 'the failure')
	assert.match(t.statuses.at(-1).message, new RegExp(`Local port ${localPort} is used`))
	other.close()
	await waitFor(() => t.status() === 'ok', 'the recovery')
})

test('reopens the port after a socket error', async () => {
	const { t } = await startBoth()
	await t.breakSocket('network is down')
	await waitFor(() => t.status() === 'connection_failure', 'the failure')
	await waitFor(() => t.status() === 'ok', 'the recovery')
})

test('closes the old port after a message could not be sent', async () => {
	const { lpu, t } = await startBoth()
	t.sendError = 'sending failed'
	await waitFor(() => t.status() === 'connection_failure', 'the failure')
	t.sendError = undefined
	await waitFor(() => t.status() === 'ok', 'the recovery')
	assert.equal(openPorts(), 1)
	await t.run('release_playback', { index: 3 })
	await lastCommand(lpu, 'pb03/re')
})

test('commands keep their order when a level is set twice', async () => {
	const { lpu, t } = await startBoth()
	Module.TIMING.spacing = 10
	cleanups.push(() => (Module.TIMING.spacing = 1))
	await Promise.all([
		// So that the rest has to wait
		t.run('release_playback', { index: 9 }),
		t.run('set_intensity', { index: 1, intensity: 0 }),
		t.run('release_playback', { index: 1 }),
		t.run('set_intensity', { index: 1, intensity: 50 }),
		t.run('set_intensity', { index: 1, intensity: 100 }),
	])
	await lastCommand(lpu, 'pb01/in=100')
	assert.deepEqual(lpu.commands(), ['pb09/re', 'pb01/in=0', 'pb01/re', 'pb01/in=100'])
})

test('levels stay behind older commands that change them, and ahead of the end of blackout', async () => {
	const { lpu, t } = await startBoth({ poll: false })
	const { spacing } = Module.TIMING
	Module.TIMING.spacing = 15
	cleanups.push(() => (Module.TIMING.spacing = spacing))
	// The first press ends while the rest is still waiting
	await Promise.all([
		...Array.from({ length: 10 }, (_, i) => t.run('control_playback_go', { index: i + 1 })),
		t.run('set_all_intensity', { intensity: 0.5 }),
		t.run('set_intensity', { index: 1, intensity: 100 }),
	])
	await waitFor(() => lpu.commands().includes('pb01/in=100'), 'the level')
	await waitFor(() => lpu.commands().includes('pb10/bu=0'), 'the last press')
	const commands = lpu.commands()
	const setAll = commands.findIndex((command) => command.startsWith('pbxx/int='))
	assert.ok(setAll >= 0 && setAll < commands.indexOf('pb01/in=100'), commands.join(', '))
	assert.ok(commands.indexOf('pb01/bu=0') < setAll, commands.join(', '))

	await t.run('set_blackout', { blackout: '1' })
	await waitFor(() => lpu.blackout === 1, 'blackout')
	const before = lpu.commands().length
	await Promise.all([
		...[1, 2, 3, 4].map((index) => t.run('set_intensity', { index, intensity: 0 })),
		t.run('set_blackout', { blackout: '0' }),
	])
	await waitFor(() => lpu.blackout === 0, 'the end of blackout')
	assert.deepEqual(lpu.commands().slice(before), [...[1, 2, 3, 4].map((i) => `pb0${i}/in=0`), 'blackout=0'])

	await Promise.all([t.run('set_speed', { index: 1, speed: 20 }), t.run('set_all_speed', { speed: 0 })])
	await lastCommand(lpu, 'pbxx/spd=0')
	assert.equal(lpu.commands().at(-2), 'pb01/sp=20')
})

test('changing the LPU clears the old state', async () => {
	const { lpu, t } = await startBoth()
	lpu.set(1, 'ac', 1)
	const active = await t.feedback('playback_active', { index: 1 })
	await waitFor(() => t.variables.playback_active_1 === true && active(), 'the state')
	await t.instance.configUpdateAndLabel(
		'test',
		{ host: '127.0.0.9', port: lpu.port, localPort: await freePort(), poll: true },
		{},
	)
	assert.equal(t.variables.playback_active_1, '')
	assert.notEqual(t.status(), 'ok')
	await waitFor(() => !active(), 'the feedback to clear')
})

test('a missing or invalid address or port is a config problem', async () => {
	for (const config of [{ host: '' }, { host: undefined }, { port: 0 }]) {
		const t = await start({ port: 7000, ...config })
		assert.equal(t.status(), 'bad_config')
		await t.run('release_all')
	}
})

test('the address can be a hostname', async () => {
	const { lpu, t } = await startBoth({ host: ' localhost ' })
	await t.run('release_playback', { index: 3 })
	await lastCommand(lpu, 'pb03/re')
	lpu.set(1, 'ac', 1)
	await waitFor(() => t.variables.playback_active_1 === true, 'the state')
})

test('a hostname that does not exist is reported, and commands are not sent', async () => {
	const t = await start({ host: 'lpu.invalid', port: 7000 })
	await waitFor(() => t.status() === 'connection_failure', 'the failure')
	assert.match(t.statuses.at(-1).message, /Could not find lpu\.invalid/)
	await t.run('release_all')
	assert.ok(t.logs.some(({ message }) => /command not sent/.test(message)))
})

test('messages it does not understand are ignored', async () => {
	const { t } = await startBoth()
	for (const junk of [
		'',
		'=',
		'pb99/in=5',
		'pb01/in=',
		'pb01/in=abc',
		'pb01/toString=1',
		'pbxx/all/speed=',
		'\u0000',
	]) {
		await t.receive(junk, '127.0.0.1')
	}
	await t.receive('pb07/in=5\r\npb08/in=6\r\n', '127.0.0.1')
	await waitFor(() => t.variables.playback_intensity_8 === 6, 'both lines')
	assert.equal(t.variables.playback_intensity_7, 5)
})

test('upgrades a version 1 config', async () => {
	const lpu = await startLpu()
	const t = await startModule({ config: { host: '', port: String(lpu.port) }, upgradeIndex: -1 })
	cleanups.push(t.destroy)
	assert.deepEqual(t.config, { host: '', port: lpu.port, localPort: 17000, poll: false })
})

test('upgrades a version 2.0.0 config', async () => {
	const saved = { host: '', port: 7001, poll: true }
	const t = await startModule({ config: { ...saved }, upgradeIndex: 0 })
	cleanups.push(t.destroy)
	assert.deepEqual(t.config, { ...saved, localPort: 17000 })
})

test('buttons saved by version 2.0.0 still work', async () => {
	const { lpu, t } = await startBoth()
	const saved = { upgradeIndex: 0 }
	await t.runSaved('control_playback_flash', { index: 2 }, saved)
	await lastCommand(lpu, 'pb02/fl')
	await t.runSaved('increment_speed', { index: 2, speed: 7 }, saved)
	await lastCommand(lpu, 'pb02/sp=++7')
	const active = await t.savedFeedback('playback_active', { index: 64 }, saved)
	lpu.set(64, 'ac', 1)
	await waitFor(active, 'the feedback')
})

test('buttons saved by version 1 still work', async () => {
	const { lpu, t } = await startBoth()
	const cases = [
		// From the version 1 presets, which saved the amount as "intensity"
		['increment_speed', { index: 2, intensity: 1 }, 'pb02/sp=++1'],
		['decrement_speed', { index: 2, intensity: 1 }, 'pb02/sp=--1'],
		['increment_speed', { index: 2, speed: 7 }, 'pb02/sp=++7'],
		['increment_intensity', { index: 2, intensity: 10 }, 'pb02/in=++10'],
		['control_playback_flash', { index: 2 }, 'pb02/fl'],
		['set_all_intensity', { intensity: 0.3 }, 'pbxx/int=0.3'],
		['set_blackout', { blackout: '1' }, 'blackout=1'],
		['toggle_blackout', {}, 'blackout=0'],
	]
	for (const [actionId, options, expected] of cases) {
		await t.runSaved(actionId, options)
		await lastCommand(lpu, expected)
	}
})

test('feedback colors saved by version 1 become the button style', async () => {
	const { lpu, t } = await startBoth()
	const feedback = {
		id: 'f',
		controlId: 'bank:test',
		feedbackId: 'playback_active',
		upgradeIndex: -1,
		options: {
			index: { isExpression: false, value: 1 },
			fg: { isExpression: false, value: 1 },
			bg: { isExpression: false, value: 2 },
		},
	}
	const { updatedFeedbacks } = await t.instance.upgradeActionsAndFeedbacks(null, [], [feedback])
	assert.deepEqual(Object.keys(updatedFeedbacks[0].options), ['index'])
	assert.deepEqual(updatedFeedbacks[0].style, { color: 1, bgcolor: 2 })
	// Saved without colors, it keeps the ones it had
	const blackout = { ...feedback, feedbackId: 'blackout_mode', upgradeIndex: -1, options: {} }
	const { updatedFeedbacks: upgraded } = await t.instance.upgradeActionsAndFeedbacks(null, [], [blackout])
	assert.deepEqual(upgraded[0].style, { color: 0xffffff, bgcolor: 0x64ff00 })
	const active = await t.savedFeedback('playback_active', { index: 1, fg: 1, bg: 2 })
	lpu.set(1, 'ac', 1)
	await waitFor(active, 'the feedback')
})
