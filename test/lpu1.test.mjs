import { afterEach, beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import dgram from 'node:dgram'
import { once } from 'node:events'
import { setTimeout as sleep } from 'node:timers/promises'
import { appCommands, parseAppMessage, questions } from '../src/app-protocol.js'
import { Module, assertDefinitionsAreValid, openPorts, startModule, waitFor } from './companion-host.mjs'
import { fakeLpu1 } from './fake-lpu1.mjs'
import { fakeLpu2 } from './fake-lpu2.mjs'

Object.assign(Module.TIMING, { poll: 40, heartbeat: 60, reopen: 100, spacing: 1, retry: 60 })

const cleanups = []
let noPort
beforeEach(async () => {
	noPort = await freePort()
	// Never use the real port: the Cuety app may be running on this computer
	Module.APP.port = noPort
})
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

async function appLpu(options) {
	const lpu = await fakeLpu1(options)
	cleanups.push(() => lpu.close())
	Module.APP.port = lpu.port
	return lpu
}

async function start(config) {
	const t = await startModule({
		config: { host: '127.0.0.1', port: noPort, localPort: await freePort(), poll: true, ...config },
	})
	cleanups.push(async () => {
		await t.destroy()
		await sleep(5)
	})
	return t
}

async function startLpu1(config, prepare = () => {}) {
	const lpu = await appLpu()
	prepare(lpu)
	const t = await start(config)
	await waitFor(() => t.status() === 'ok', 'the connection')
	await waitFor(() => t.variables.playback_name_64 === 'Look 64' && t.variables.playback_speed_64 !== '', 'everything')
	return { lpu, t }
}

const hexFloat = (value) => {
	const data = Buffer.alloc(4)
	data.writeFloatLE(value)
	return data.toString('hex')
}

const lastCommand = async (lpu, expected) =>
	waitFor(() => lpu.commands().at(-1) === expected, `${expected}, got ${lpu.commands().at(-1)}`)

test('builds the same messages as the Cuety app', () => {
	// As recorded, apart from the counter
	const cases = [
		[appCommands.button(7, true), '2902220006000000 0000ffff0400 0000 00000000 01000000'],
		[appCommands.button(23, false), '2902220016000000 0000ffff0400 0000 00000000 00000000'],
		[appCommands.flash(7, '1'), '2902230006000000 0000ffff0400 0000 00000000 01000000'],
		[appCommands.flash(7, '0'), '2902230006000000 0000ffff0400 0000 00000000 00000000'],
		[appCommands.setIntensity(7, 100), '2903180006000000 0000ffff0400 0000 00000000 0000803f'],
		[appCommands.setSpeed(7, -100), '2903160006000000 0000ffff0400 0000 00000000 000080bf'],
		[appCommands.set.background(63, true), '29021e003e000000 0000ffff0400 0000 00000000 01000000'],
		[appCommands.set.exclusive(63, false), '29023a003e000000 0000ffff0400 0000 00000000 00000000'],
		[appCommands.set.go_mode(63, 'solo'), '290121003e000000 0000ffff0400 0000 00000000 03000000'],
		[appCommands.set.repeat(63, 'random'), '29012e003e000000 0000ffff0400 0000 00000000 02000000'],
		[appCommands.release(7), '291d420006000000 0000ffff0000 0000 00000000'],
		[appCommands.releaseAll(), '281d420000000000 0000ffff0000 0000 00000000'],
		[appCommands.toggleBlackout(), '281d4e0000000000 0000ffff0000 0000 00000000'],
		[questions.blackout(), '281d4f0000000000 0000ffff0000 0000 00000000'],
		[questions.name(2), '291d050001000000 0000ffff0000 0000 00000000'],
	]
	for (const [message, expected] of cases) {
		assert.notEqual(message.readUInt16LE(14), 0)
		message.writeUInt16LE(0, 14)
		assert.equal(message.toString('hex'), expected.replaceAll(' ', ''))
	}
})

test('reads what a real LPU answers', () => {
	const read = (hex) => parseAppMessage(Buffer.from(hex.replaceAll(' ', ''), 'hex'))
	const change = (property, value, index = 7) => ({ property, index, value })
	const pushed = (field, value, type = '81') =>
		read(`29${type}${field}00 0600 00000000 0000 0400 0000 00000000 ${value}`)
	const properties = (value) => read(`290130000600 00000000 ffff 0400 1000 00000000 ${value}`)

	const state = (name) => [change('state', name), change('active', ['starting', 'running', 'stopping'].includes(name))]
	const settings = (background, exclusive, mode, repeat) => [
		change('background', background),
		change('exclusive', exclusive),
		change('go_mode', mode),
		change('repeat', repeat),
	]
	const cues = (cue, count) => [change('cue', cue), change('cues', count)]
	// With the settings the Cuety app showed for them
	assert.deepEqual(properties('020101ff'), [
		...state('stopped'),
		...cues('-', 1),
		...settings(false, true, 'go', 'loop'),
	])
	assert.deepEqual(properties('200101ff'), [
		...state('stopped'),
		...cues('-', 1),
		...settings(false, false, 'flash', 'loop'),
	])
	assert.deepEqual(properties('002118ff'), [
		...state('stopped'),
		...cues('-', 24),
		...settings(false, false, 'go', 'random'),
	])
	assert.deepEqual(properties('02030100'), [...state('running'), ...cues(1, 1), ...settings(false, true, 'go', 'loop')])
	// An unused playback that says cue 0
	assert.deepEqual(properties('02000000'), [...state('empty'), ...cues('-', 0), ...settings(false, true, 'go', 'loop')])
	assert.deepEqual(pushed('1d', '01000000', '82'), [change('background', true)])

	assert.deepEqual(pushed('24', '02000000'), state('starting'))
	assert.deepEqual(pushed('24', '03000000'), state('running'))
	assert.deepEqual(pushed('24', '04000000'), state('stopping'))
	assert.deepEqual(pushed('24', '01000000'), state('stopped'))
	assert.deepEqual(pushed('24', '09000000'), [])
	assert.deepEqual(pushed('2f', '00000000'), [change('cue', 1)])
	assert.deepEqual(pushed('2f', 'ff000000'), [change('cue', '-')])
	assert.deepEqual(pushed('50', '01000000', '82'), [change('button', true)])
	assert.deepEqual(read('28024f00000000000000ffff040001000000000001000000'), [{ property: 'blackout', value: true }])

	for (const junk of [
		'',
		'29',
		'2901',
		'29'.repeat(20),
		'29030000000000000000ffff040001000000000000',
		'ff'.repeat(24),
	]) {
		assert.deepEqual(read(junk), [])
	}
})

test('finds an LPU-1 by itself, and only offers what it can do', async () => {
	const { t } = await startLpu1()
	await assertDefinitionsAreValid(t)
	assert.ok(t.logs.some(({ message }) => message === 'Found an LPU-1'))
	for (const id of ['playback_jump', 'playback_goback', 'set_all_intensity', 'set_all_speed']) {
		assert.ok(!(id in t.actions), id)
	}
	assert.ok(!('playback_back' in t.presets) && !('cue_jump' in t.presets))
	assert.ok('control_playback_go' in t.actions && 'playback_go' in t.presets)
	assert.ok('control_playback_flash' in t.actions && 'playback_flash' in t.presets)
	assert.ok('set_go_mode' in t.actions && 'set_go_mode_flash' in t.presets && 'set_exclusive' in t.presets)
})

test('shows an LPU-1 that already has something running', async () => {
	const { t } = await startLpu1({}, (lpu) => {
		Object.assign(lpu.playbacks[6], { state: 3, cue: 2, in: 0.5, sp: -0.1 })
		lpu.blackout = 1
	})
	assert.equal(t.variables.playback_name_7, 'Look 7')
	assert.equal(t.variables.playback_active_7, true)
	assert.equal(t.variables.playback_cue_7, 3)
	assert.equal(t.variables.playback_intensity_7, 50)
	assert.equal(t.variables.playback_speed_7, -10)
	assert.equal(t.variables.blackout_mode, true)
	assert.equal(t.variables.playback_active_8, false)
	assert.equal(t.variables.playback_cue_8, '-')
})

test('controls an LPU-1', async () => {
	const { lpu, t } = await startLpu1()
	const cases = [
		['control_playback_button_on', { index: 7 }, '29 22 7 01000000'],
		['control_playback_button_off', { index: 7 }, '29 22 7 00000000'],
		['set_intensity', { index: 7, intensity: 50 }, '29 18 7 0000003f'],
		['set_speed', { index: 7, speed: -50 }, '29 16 7 000000bf'],
		['release_playback', { index: 7 }, '29 42 7'],
		['release_all', {}, '28 42 1'],
	]
	for (const [actionId, options, expected] of cases) {
		await t.run(actionId, options)
		await lastCommand(lpu, expected)
	}
	await waitFor(() => t.variables.playback_intensity_7 === 50 && t.variables.playback_speed_7 === -50, 'the levels')
})

test('changes the settings of a playback on an LPU-1, without polling', async () => {
	const { lpu, t } = await startLpu1({ poll: false })
	const pb = lpu.playbacks[6]
	const isFlash = await t.feedback('playback_setting', { index: 7, setting: 'go_mode=flash' })
	const isExclusive = await t.feedback('playback_setting', { index: 7, setting: 'exclusive' })
	assert.ok(!isFlash() && isExclusive())
	const cases = [
		['set_go_mode', 'flash', '29 21 7 02000000', 'go_mode', 'flash'],
		['set_repeat', 'off', '29 2e 7 03000000', 'repeat', 'off'],
		['set_background', '1', '29 1e 7 01000000', 'background', true],
		['set_exclusive', 'toggle', '29 3a 7 00000000', 'exclusive', false],
		['set_background', 'toggle', '29 1e 7 00000000', 'background', false],
		// As an expression with one of the module's own variables gives
		['set_background', true, '29 1e 7 01000000', 'background', true],
		['set_background', false, '29 1e 7 00000000', 'background', false],
	]
	for (const [actionId, value, expected, property, shown] of cases) {
		await t.run(actionId, { index: 7, value })
		await lastCommand(lpu, expected)
		assert.equal(t.variables[`playback_${property}_7`], shown)
	}
	assert.deepEqual([pb.mode, pb.repeat, pb.flags], [2, 3, 0])
	await waitFor(() => isFlash() && !isExclusive(), 'the feedbacks')
	// It is read back, so a change made in the app meanwhile shows up
	pb.mode = 3
	await waitFor(() => t.variables.playback_go_mode_7 === 'solo', 'the real setting')
})

/** Actions that give every playback the same level */
const setEvery = (property, value) =>
	Array.from({ length: 64 }, (_, i) => [`set_${property}`, { index: i + 1, [property]: value }])
const runAll = (t, ...actions) => Promise.all(actions.map(([id, options]) => t.run(id, options)))

test('sets many levels and goes forward on an LPU-1', async () => {
	const { lpu, t } = await startLpu1({ poll: false })
	// The second ones replace what hasn't been sent yet
	await runAll(t, ...setEvery('intensity', 90), ...setEvery('intensity', 50))
	await waitFor(() => lpu.playbacks.every((pb) => Math.abs(pb.in - 0.5) < 1e-6), 'all intensities')
	assert.ok(lpu.commands().length < 70, `${lpu.commands().length} commands`)
	assert.equal(t.variables.playback_intensity_64, 50)

	await t.run('playback_goforward', { index: 7 })
	await lastCommand(lpu, '29 22 7 00000000')
	assert.equal(lpu.commands().at(-2), '29 22 7 01000000')
	// In another mode the button would do something else
	await t.run('set_go_mode', { index: 7, value: 'toggle' })
	await lastCommand(lpu, '29 21 7 01000000')
	await t.run('playback_goforward', { index: 7 })
	assert.ok(t.logs.some(({ message }) => message === 'Playback 7 not changed: its Go Mode is toggle, and has to be go'))
	assert.equal(lpu.commands().at(-1), '29 21 7 01000000')
})

test('a long press is long enough after many other commands', async () => {
	const { lpu, t } = await startLpu1({ poll: false })
	Module.TIMING.spacing = 10
	cleanups.push(() => (Module.TIMING.spacing = 1))
	// These go first, so the press has to wait
	const others = Array.from({ length: 50 }, (_, i) => ['release_playback', { index: i + 10 }])
	await runAll(t, ...others, ['control_playback_release', { index: 7 }])
	await waitFor(() => lpu.commands().includes('29 22 7 01000000'), 'the press')
	const pressed = Date.now()
	await waitFor(() => lpu.commands().includes('29 22 7 00000000'), 'letting go')
	const held = Date.now() - pressed
	assert.ok(held > 1150 && held < 1550, `held for ${held} ms`)
})

test('a short press stays short with many other commands behind it', async () => {
	const { lpu, t } = await startLpu1({ poll: false })
	Module.TIMING.spacing = 10
	cleanups.push(() => (Module.TIMING.spacing = 1))
	const [press, letGo] = ['29 22 7 01000000', '29 22 7 00000000']
	await runAll(t, ['control_playback_go', { index: 7 }], ...setEvery('intensity', 40))
	await waitFor(() => lpu.commands().includes(press), 'the press')
	const pressed = Date.now()
	await waitFor(() => lpu.commands().includes(letGo), 'letting go')
	const held = Date.now() - pressed
	assert.ok(held < 300, `held for ${held} ms`)
	await waitFor(() => lpu.playbacks.every((pb) => Math.abs(pb.in - 0.4) < 1e-6), 'all intensities')
})

test('commands for a playback stay in order, and levels of others do not hold them up', async () => {
	const { lpu, t } = await startLpu1({ poll: false })
	Module.TIMING.spacing = 10
	cleanups.push(() => (Module.TIMING.spacing = 1))
	const button = (index, on) => `29 22 ${index} 0${on}000000`
	// Run actions at once, and return what the LPU got until it has been quiet for a while
	const run = async (...actions) => {
		const before = lpu.commands().length
		await runAll(t, ...actions)
		let count
		do {
			count = lpu.commands().length
			await sleep(150)
		} while (lpu.commands().length > count)
		return lpu.commands().slice(before)
	}
	const hold = (index) => ['control_playback_button_on', { index }]
	const letGo = (index) => ['control_playback_button_off', { index }]
	const go = (index) => ['control_playback_go', { index }]
	const isButton = (command) => command.startsWith('29 22')

	const letGos = [1, 2, 3, 4]
	assert.deepEqual(
		await run(...letGos.map(letGo)),
		letGos.map((index) => button(index, 0)),
	)
	// The playback has to start after everything was released, and at its new level
	const release = await run(
		...setEvery('speed', 50),
		['release_all', {}],
		['set_intensity', { index: 7, intensity: 20 }],
		letGo(7),
	)
	const position = release.indexOf(button(7, 0))
	assert.ok(position >= 2 && position <= 5, release.slice(0, 8).join(', '))
	const levels = release.filter((command, i) => command.split(' ')[2] === '7' && !isButton(command) && i < position)
	assert.equal(levels.length, 2, release.slice(0, 8).join(', '))

	// A tap stays a tap, however many levels are waiting
	const tap = await run(hold(7), ...setEvery('intensity', 30), hold(8), letGo(7), letGo(8))
	assert.ok(tap.indexOf(button(7, 0)) - tap.indexOf(button(7, 1)) < 6, tap.slice(0, 10).join(', '))
	assert.equal(tap.length, 68)
	const presses = await run(go(7), ...setEvery('intensity', 40), go(8), go(8))
	assert.ok(presses.indexOf(button(7, 0)) < 25, `let go after ${presses.indexOf(button(7, 0))} commands`)
	assert.deepEqual(presses.filter((command) => command === button(8, 1)).length, 2)

	// Short presses end in the order they started
	assert.deepEqual(
		await run(...[1, 2, 3].map(go)),
		[1, 0].flatMap((on) => [1, 2, 3].map((index) => button(index, on))),
	)
})

test('pressing long again while it is held does not make it a short press', async () => {
	const { lpu, t } = await startLpu1({ poll: false })
	const press = '29 22 7 01000000'
	const letGo = '29 22 7 00000000'
	await t.run('control_playback_release', { index: 7 })
	const pressed = Date.now()
	await sleep(300)
	await t.run('control_playback_release', { index: 7 })
	await waitFor(() => lpu.commands().includes(letGo), 'letting go')
	assert.ok(Date.now() - pressed > 1150, `held for ${Date.now() - pressed} ms`)
	await sleep(50)
	assert.deepEqual(lpu.commands(), [press, letGo])
	// A short press meanwhile comes after it
	await t.run('control_playback_release', { index: 7 })
	await t.run('control_playback_go', { index: 7 })
	await waitFor(() => lpu.commands().length === 6, 'both')
	assert.deepEqual(lpu.commands(), [press, letGo, press, letGo, press, letGo])
})

test('flashes a playback on an LPU-1', async () => {
	const { lpu, t } = await startLpu1()
	await t.run('control_playback_flash', { index: 7, state: '1' })
	await waitFor(() => t.variables.playback_active_7 === true && t.variables.playback_cue_7 === 1, 'the flash')
	await t.run('control_playback_flash', { index: 7, state: '0' })
	await waitFor(() => t.variables.playback_active_7 === false && t.variables.playback_cue_7 === '-', 'the end')
	// What version 1 sent did nothing
	await t.run('control_playback_flash', { index: 7, state: '' })
	await sleep(30)
	assert.deepEqual(lpu.commands(), ['29 23 7 01000000', '29 23 7 00000000'])
})

test('follows an LPU-1 live, without polling', async () => {
	const { lpu, t } = await startLpu1({ poll: false })
	const active = await t.feedback('playback_active', { index: 2 })
	lpu.setState(2, 2, 0)
	await waitFor(() => active() && t.variables.playback_cue_2 === 1, 'the start')
	lpu.setState(2, 1, 0xff)
	await waitFor(() => !active() && t.variables.playback_cue_2 === '-', 'the end')
})

test('quick steps on an LPU-1 add up, and stop at the limits', async () => {
	const { lpu, t } = await startLpu1({}, (l) => (l.playbacks[2].in = 0.5))
	for (let i = 0; i < 8; i++) {
		await t.run('increment_intensity', { index: 3, intensity: 5 })
		await sleep(3)
	}
	assert.equal(t.variables.playback_intensity_3, 90)
	await waitFor(() => Math.round(lpu.playbacks[2].in * 100) === 90, 'the steps')
	await t.run('increment_intensity', { index: 3, intensity: 50 })
	await waitFor(() => lpu.playbacks[2].in === 1, 'full')
	await t.run('decrement_intensity', { index: 3, intensity: 100 })
	await t.run('decrement_intensity', { index: 3, intensity: 10 })
	await waitFor(() => lpu.playbacks[2].in === 0, 'zero')
	assert.equal(t.variables.playback_intensity_3, 0)
	await t.run('decrement_speed', { index: 3, speed: 30 })
	await waitFor(() => Math.round(lpu.playbacks[2].sp * 100) === -30, 'the speed')
})

test('shows the real speed when the Cuety app rounds it straight away, without polling', async () => {
	const { lpu, t } = await startLpu1({ poll: false })
	await t.run('set_speed', { index: 7, speed: -21 })
	await lastCommand(lpu, `29 16 7 ${hexFloat(-0.21)}`)
	// As the app does, through the LPU
	const app = dgram.createSocket('udp4')
	app.send(appCommands.setSpeed(7, -20), lpu.port, '127.0.0.1')
	await waitFor(() => lpu.playbacks[6].sp > -0.205, 'the app')
	app.close()
	assert.equal(t.variables.playback_speed_7, -21)
	await waitFor(() => t.variables.playback_speed_7 === -20, 'the rounded speed')
})

test('blackout on an LPU-1 is only toggled when needed', async () => {
	const { lpu, t } = await startLpu1()
	const toggles = () => lpu.commands().filter((c) => c === '28 4e 1').length
	await t.run('set_blackout', { blackout: '0' })
	await t.run('set_blackout', { blackout: '1' })
	await t.run('set_blackout', { blackout: '1' })
	await waitFor(() => lpu.blackout === 1, 'blackout')
	await sleep(30)
	assert.equal(toggles(), 1)
	await t.run('toggle_blackout')
	await waitFor(() => lpu.blackout === 0, 'the end of blackout')
	assert.equal(toggles(), 2)
})

test('polling finds changes an LPU-1 did not report', async () => {
	const { lpu, t } = await startLpu1()
	lpu.silent = true
	lpu.playbacks[9].name = 'Renamed'
	lpu.setState(10, 3, 0)
	lpu.blackout = 1
	await waitFor(() => t.variables.playback_name_10 === 'Renamed' && t.variables.playback_active_10 === true, 'it')
	await waitFor(() => t.variables.blackout_mode === true, 'blackout')
})

for (const poll of [true, false]) {
	test(`reports an LPU-1 that goes away and comes back, with polling ${poll ? 'on' : 'off'}`, async () => {
		const { lpu, t } = await startLpu1({ poll })
		lpu.online = false
		await waitFor(() => t.status() === 'connection_failure', 'the failure')
		lpu.playbacks[4].in = 0.8
		lpu.online = true
		await waitFor(() => t.status() === 'ok', 'the recovery')
		await waitFor(() => t.variables.playback_intensity_5 === 80, 'the state missed while away')
	})
}

test('the names, blackout state and settings of an LPU-2 use the protocol of the app', async () => {
	const app = await appLpu({ label: 'LPU-2' })
	app.blackout = 1
	app.playbacks[0].in = 0.33
	const lpu = await fakeLpu2()
	cleanups.push(() => lpu.close())
	const t = await start({ port: lpu.port })
	await waitFor(() => t.variables.playback_name_64 === 'Look 64', 'the names')
	await waitFor(() => t.variables.blackout_mode === true, 'blackout')
	assert.ok(t.logs.some(({ message }) => message === 'Found an LPU-2'))
	assert.ok('playback_jump' in t.actions)
	// Everything else comes from the documented protocol
	assert.equal(t.variables.playback_intensity_1, 0)
	await t.run('set_intensity', { index: 1, intensity: 40 })
	await waitFor(() => lpu.commands().at(-1) === 'pb01/in=40', 'the documented command')
	assert.deepEqual(app.commands(), [])
	// Except for these, which it can't do
	await t.run('set_go_mode', { index: 1, value: 'solo' })
	await lastCommand(app, '29 21 1 03000000')
	assert.equal(t.variables.playback_go_mode_1, 'solo')
	assert.equal(lpu.commands().at(-1), 'pb01/in=40')
	await waitFor(() => t.variables.playback_repeat_64 === 'random', 'the settings')
	assert.equal(t.variables.playback_exclusive_1, true)
})

test('an LPU-1 replaced by an LPU-2 is recognized', async () => {
	const lpu2 = await fakeLpu2()
	cleanups.push(() => lpu2.close())
	lpu2.online = false
	const { lpu, t } = await startLpu1({ port: lpu2.port })
	assert.ok(!('playback_jump' in t.actions))
	lpu.online = false
	await waitFor(() => t.status() === 'connection_failure', 'the failure')
	lpu2.online = true
	await waitFor(() => t.status() === 'ok', 'the recovery')
	assert.ok('playback_jump' in t.actions)
})

test('says so when the device can not be controlled', async () => {
	await appLpu({ label: 'LPU-2' })
	const a = await start()
	await waitFor(() => a.status() === 'connection_failure', 'the failure')
	assert.equal(a.statuses.at(-1).message, `The LPU-2 at 127.0.0.1 does not answer on port ${noPort}`)
	await appLpu({ label: 'CueCore3' })
	const b = await start()
	await waitFor(() => b.status() === 'connection_failure', 'the failure')
	assert.equal(b.statuses.at(-1).message, '127.0.0.1 is a CueCore3, not an LPU-1 or LPU-2')
})

test('sums up which playbacks are active', async () => {
	const { lpu, t } = await startLpu1()
	const any = await t.feedback('any_active')
	assert.deepEqual([t.variables.active_count, t.variables.active_playbacks, any()], [0, '', false])
	assert.equal(t.variables.lpu_model, 'LPU-1')
	lpu.playbacks[6].name = ''
	await waitFor(() => t.variables.playback_name_7 === '', 'the name to go')
	lpu.setState(12, 3, 0)
	lpu.setState(7, 2, 0)
	await waitFor(() => t.variables.active_count === 2 && any(), 'both')
	assert.equal(t.variables.active_playbacks, '7, 12')
	assert.equal(t.variables.active_names, 'Playback 7, Look 12')
	lpu.setState(7, 1, 0xff)
	lpu.setState(12, 1, 0xff)
	await waitFor(() => t.variables.active_count === 0 && !any(), 'neither')
	assert.equal(t.variables.active_names, '')
})

test('feedbacks show the state, the cue and any value', async () => {
	const { lpu, t } = await startLpu1()
	const starting = await t.feedback('playback_state', { index: 2, state: 'starting' })
	const stopped = await t.feedback('playback_state', { index: 2, state: 'stopped' })
	const third = await t.feedback('playback_cue', { index: 2, cue: 3 })
	const name = await t.feedback('playback_value', { index: 2 })
	const level = await t.feedback('playback_value', { index: 2, property: 'intensity' })
	assert.deepEqual([starting(), stopped(), third(), name(), level()], [false, true, false, 'Look 2', 100])
	lpu.setState(2, 2, 2)
	await t.run('set_intensity', { index: 2, intensity: 25 })
	await waitFor(() => starting() && !stopped() && third() && level() === 25, 'the changes')
})

test('toggling starts a playback, and releases it when it is active', async () => {
	const { lpu, t } = await startLpu1()
	await t.run('playback_toggle', { index: 4 })
	await waitFor(() => t.variables.playback_state_4 === 'starting', 'the start')
	assert.deepEqual(lpu.commands(), ['29 22 4 01000000', '29 22 4 00000000'])
	await t.run('playback_toggle', { index: 4 })
	await waitFor(() => t.variables.playback_state_4 === 'stopped', 'the release')
	assert.equal(lpu.commands().at(-1), '29 42 4')
	// Pressing it while it fades out brings it back
	lpu.setState(4, 4, 0)
	await waitFor(() => t.variables.playback_state_4 === 'stopping', 'the fade')
	await t.run('playback_toggle', { index: 4 })
	await lastCommand(lpu, '29 22 4 00000000')
})

test('does not start a playback that would only blink', async () => {
	const { lpu, t } = await startLpu1({}, ({ playbacks }) => {
		playbacks[3].mode = 2
		playbacks[4].mode = 3
	})
	for (const index of [4, 5]) {
		await t.run('playback_toggle', { index })
		assert.ok(t.logs.some(({ message }) => message.startsWith(`Playback ${index} not started`)))
	}
	// It can still be released
	assert.deepEqual(lpu.commands(), [])
	lpu.setState(4, 3, 0)
	await waitFor(() => t.variables.playback_state_4 === 'running', 'the state')
	await t.run('playback_toggle', { index: 4 })
	await lastCommand(lpu, '29 42 4')
	assert.equal(lpu.commands().length, 1)
})

test('reads the Go Mode again when it stops a playback from starting', async () => {
	const { lpu, t } = await startLpu1({ poll: false }, ({ playbacks }) => (playbacks[3].mode = 2))
	// Changed in the app, which is not reported
	lpu.playbacks[3].mode = 0
	await t.run('playback_toggle', { index: 4 })
	await waitFor(() => t.variables.playback_go_mode_4 === 'go', 'the real mode')
	await t.run('playback_toggle', { index: 4 })
	await lastCommand(lpu, '29 22 4 00000000')
})

test('uses the state from the app when an LPU-2 does not tell whether a playback is active', async () => {
	const app = await appLpu({ label: 'LPU-2' })
	app.setState(3, 3, 0)
	const lpu = await fakeLpu2()
	cleanups.push(() => lpu.close())
	// Other devices took all of its places
	for (let i = 0; i < 4; i++) lpu.clients.push({ address: '127.0.0.1', port: noPort })
	const t = await start({ port: lpu.port, poll: false })
	await waitFor(
		() => t.variables.playback_state_3 === 'running' && t.variables.playback_state_4 === 'stopped',
		'states',
	)
	assert.equal(t.variables.playback_active_3, '')
	await t.run('playback_toggle', { index: 3 })
	await lastCommand(lpu, 'pb03/re')
	await t.run('playback_toggle', { index: 4 })
	await lastCommand(lpu, 'pb04/bu=0')
})

test('does nothing to a playback when it is not known whether it is active', async () => {
	const lpu = await appLpu()
	lpu.setState(60, 3, 0)
	// Playback 60 is one of the last to be read
	const { spacing } = Module.TIMING
	Module.TIMING.spacing = 20
	cleanups.push(() => (Module.TIMING.spacing = spacing))
	const t = await start({ poll: false })
	await waitFor(() => t.status() === 'ok', 'the connection')
	assert.equal(t.variables.playback_active_60, '')
	await t.run('playback_toggle', { index: 60 })
	assert.ok(t.logs.some(({ message }) => message.startsWith('Playback 60 not started or released')))
	await waitFor(() => t.variables.playback_active_60 === true, 'the state')
	assert.deepEqual(lpu.commands(), [])
	await t.run('playback_toggle', { index: 60 })
	await lastCommand(lpu, '29 42 60')
})

test('does not show a setting as changed when the port of the app is blocked', async () => {
	const lpu = await fakeLpu2()
	cleanups.push(() => lpu.close())
	const t = await start({ port: lpu.port })
	await waitFor(() => t.status() === 'ok', 'the connection')
	await t.run('set_go_mode', { index: 1, value: 'flash' })
	assert.equal(t.variables.playback_go_mode_1, '')
	assert.ok(t.logs.some(({ message }) => message.startsWith('Go Mode of playback 1 may not have changed')))
})

test('ready-made buttons for the settings do what they say', async () => {
	const { lpu, t } = await startLpu1()
	const cases = {
		set_go_mode_go: '29 21 7 00000000',
		set_go_mode_toggle: '29 21 7 01000000',
		set_go_mode_flash: '29 21 7 02000000',
		set_go_mode_solo: '29 21 7 03000000',
		set_repeat_loop: '29 2e 7 00000000',
		set_repeat_bounce: '29 2e 7 01000000',
		set_repeat_random: '29 2e 7 02000000',
		set_repeat_off: '29 2e 7 03000000',
		set_background: '29 1e 7 01000000',
		set_exclusive: '29 3a 7 00000000',
	}
	const settings = Object.keys(t.presets).filter((id) => id.startsWith('set_'))
	assert.deepEqual(settings.sort(), Object.keys(cases).sort())
	for (const [presetId, expected] of Object.entries(cases)) {
		await t.runPreset(presetId, 'down', { playback: 7 })
		await lastCommand(lpu, expected)
	}
})

test('a value in a local variable follows every kind of change', async () => {
	const { lpu, t } = await startLpu1({ poll: false })
	const value = (property) => t.feedback('playback_value', { index: 2, property })
	const [button, active, state, cue, mode] = [
		await value('button'),
		await value('active'),
		await value('state'),
		await value('cue'),
		await value('go_mode'),
	]
	await t.run('control_playback_button_on', { index: 2 })
	await waitFor(() => button() === true, 'the button')
	lpu.setState(2, 3, 4)
	await waitFor(() => active() === true && state() === 'running' && cue() === 5, 'the state')
	await t.run('set_go_mode', { index: 2, value: 'solo' })
	await waitFor(() => mode() === 'solo', 'the setting')
})

test('the preset list shows the names of the playbacks', async () => {
	const { t } = await startLpu1()
	const names = () => t.structure.find(({ id }) => id === 'playbacks').definitions[0].templateValues
	await waitFor(() => names()[6].name === '7: Look 7', 'the names')
	// Another LPU has other names
	await t.instance.configUpdateAndLabel('test', { ...t.config, host: '127.0.0.9' }, {})
	assert.ok(!names()[6].name.includes('Look 7'), names()[6].name)
})

test('many commands at once are spaced out, before any questions', async () => {
	const lpu = await appLpu()
	Object.assign(Module.TIMING, { spacing: 10 })
	cleanups.push(() => Object.assign(Module.TIMING, { spacing: 1 }))
	const t = await start()
	await waitFor(() => t.status() === 'ok', 'the connection')
	lpu.received.length = 0
	const started = Date.now()
	await Promise.all(Array.from({ length: 10 }, (_, i) => t.run('release_playback', { index: i + 1 })))
	await waitFor(() => lpu.commands().length === 10, 'all of them')
	assert.ok(Date.now() - started >= 80, `took ${Date.now() - started} ms`)
	// The first question may already have been on its way
	assert.ok(lpu.received.slice(1, 10).every((text) => text.startsWith('29 42')))
})

test('questions that get lost are asked again', async () => {
	const lpu = await appLpu()
	lpu.loses = (count) => count < 200 && count % 3 === 0
	const t = await start({ poll: false })
	await waitFor(
		() => Object.entries(t.variables).every(([id, value]) => value !== '' || /button|active_/.test(id)),
		'everything, despite the losses',
	)
	assert.equal(t.variables.playback_name_64, 'Look 64')
})
