import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import vm from 'node:vm'
import {
  start,
  advance,
  control,
  deadline,
  defaults,
  clock,
  cue,
  topic,
  nextClock,
  speechBody,
  speechData,
} from '../core.mjs'

const min = 60000
const s = { ...defaults, language: 'en', topics: 'Python, SQL, Graphs' }
const now = +new Date(2026, 4, 15, 9, 0, 10)
test('Pomodoro advances at boundaries and advances through verified time', () => {
  const first = start(s, now)
  assert.equal(first.end, now + 25 * min)
  assert.equal(advance(first, s, now + 25 * min - 1), first)
  const rest = advance(first, s, now + 25 * min)
  assert.equal(rest.phase, 'break')
  assert.equal(rest.end, now + 30 * min)
  const third = advance(first, s, now + 60 * min + 42)
  assert.equal(third.round, 3)
  assert.equal(third.phase, 'focus')
  assert.equal(advance(first, s, now + 125 * min).phase, 'done')
})
test('Pause, resume, skip and reset', () => {
  const t = start(s, now)
  const paused = control(t, s, now + 5 * min, 'toggle')
  assert.equal(deadline(paused), 0)
  assert.equal(advance(paused, s, now + 90 * min), paused)
  const resumed = control(paused, s, now + 90 * min, 'toggle')
  assert.equal(resumed.end, now + 110 * min)
  const rest = control(resumed, s, now + 92 * min, 'skip')
  assert.equal(rest.end, now + 97 * min)
  const next = control(rest, s, now + 93 * min, 'skip')
  assert.equal(next.round, 2)
  assert.equal(control(next, s, now + 94 * min, 'reset').phase, 'idle')
})
test('One round ends with no extra break and formatting rounds up', () => {
  const one = { ...s, rounds: 1 }
  assert.equal(advance(start(one, now), one, now + 25 * min).phase, 'done')
  assert.equal(clock(999), '00:01')
  assert.equal(clock(0), '00:00')
  assert.equal(clock(135 * min), '135:00')
})
test('Schedule rolls over midnight and hard stop still applies while paused', () => {
  const scheduled = start(s, now, '23:55', '00:06')
  assert.equal(scheduled.phase, 'waiting')
  assert.equal(scheduled.stop - scheduled.end, 11 * min)
  const t = advance(scheduled, s, scheduled.end)
  assert.equal(t.phase, 'focus')
  const paused = control(t, s, scheduled.end + min, 'toggle')
  assert.equal(deadline(paused), scheduled.stop)
  assert.equal(advance(paused, s, scheduled.stop).phase, 'done')
  assert.equal(advance(paused, s, scheduled.stop).timedOut, true)
  assert.equal(advance(scheduled, s, scheduled.stop).phase, 'done')
  assert.ok(nextClock('08:59', now) > now)
})
test('Voice cues use the right topic, rotate, and support Hinglish', () => {
  assert.equal(topic(s, 4), 'Python')
  const t = { phase: 'break', round: 2 }
  assert.match(cue(s, t, 0), /Prashant.*SQL/)
  assert.match(cue(s, t, 1), /SQL.*Graphs/)
  assert.notEqual(cue(s, t, 0), cue(s, t, 2))
  assert.match(cue({ ...s, language: 'hi' }, t), /SQL.*ho gaya/)
  assert.equal(cue(s, { phase: 'waiting' }), '')
})
test('Speech payload includes only cue and voice configuration', () => {
  const data = speechBody({ ...s, key: 'fake', track: 'private' }, 'Ready?')
  assert.equal(data.input[0].content[0].text, 'Ready?')
  assert.equal(data.store, false)
  assert.doesNotMatch(JSON.stringify(data), /fake|private|SQL/)
  assert.equal(
    speechData({ steps: [{ type: 'model_output', content: [{ type: 'audio', data: 'xyz' }] }] }),
    'xyz',
  )
  assert.equal(speechData({ steps: [] }), undefined)
})
function simulate(mode, frequency = 880, sampleRate = 48000) {
  let Processor
  vm.runInNewContext(readFileSync(new URL('../mask.js', import.meta.url), 'utf8'), {
    sampleRate,
    registerProcessor: (name, klass) => {
      Processor = klass
    },
    AudioWorkletProcessor: class {
      port = {}
    },
  })
  const fx = new Processor()
  const n = 32768,
    l = new Float32Array(n),
    r = new Float32Array(n)
  const channels = () => [new Float32Array(128), new Float32Array(128)]
  const v = channels(),
    b = channels()
  let error = 0,
    voice = 0,
    back = 0
  for (let i = 0; i < n; i++) {
    l[i] = 0.4 * Math.sin((2 * Math.PI * i * frequency) / sampleRate)
    r[i] = mode === 'side' ? -l[i] : mode === 'stereo' ? 0.3 * Math.cos(i * 0.074) : l[i]
  }
  for (let i = 0; i < n; i += 128) {
    fx.process([[l.subarray(i, i + 128), r.subarray(i, i + 128)]], [v, b])
    for (let j = 0; j < 128; j++) {
      const k = i + j - 2048
      if (k < 4096) continue
      error = Math.max(error, Math.abs(v[0][j] + b[0][j] - l[k]), Math.abs(v[1][j] + b[1][j] - r[k]))
      voice += v[0][j] ** 2
      back += b[0][j] ** 2
    }
  }
  return { error, voice, back }
}
test('Original left and right are preserved after latency at two sample rates', () => {
  for (const sr of [44100, 48000]) assert.ok(simulate('stereo', 550, sr).error < 1e-6)
})
test('A centred midrange test tone moves into the voice estimate', () => {
  const { voice, back } = simulate('centre')
  assert.ok(voice > back * 100)
})
test('Stereo difference and low bass stay in the backing', () => {
  assert.equal(simulate('side').voice, 0)
  const { voice, back } = simulate('centre', 45)
  assert.ok(voice < back * 0.01)
})
test('Manifest entry points, assets and permissions', () => {
  const dir = new URL('../', import.meta.url)
  const m = JSON.parse(readFileSync(new URL('manifest.json', dir)))
  assert.equal(m.manifest_version, 3)
  for (const p of [
    ...Object.values(m.icons),
    m.background.service_worker,
    m.options_ui.page,
    'engine.html',
    'mask.js',
  ])
    assert.ok(existsSync(new URL(p, dir)))
  assert.deepEqual(m.host_permissions, ['https://generativelanguage.googleapis.com/*'])
  assert.equal(m.permissions.includes('tabs'), false)
})
test('WAV encodes stereo samples in little-endian order with valid sizes', async () => {
  const { encodeWav } = await import('../textures.mjs')
  const wav = encodeWav({
    length: 2,
    sampleRate: 44100,
    getChannelData: (i) => (i ? [0.5, -0.5] : [1, 0]),
  })
  const data = Buffer.from(await wav.arrayBuffer())
  assert.equal(data.toString('ascii', 0, 4), 'RIFF')
  assert.equal(data.readUInt32LE(4), data.length - 8)
  assert.equal(data.readUInt16LE(22), 2)
  assert.equal(data.readUInt32LE(24), 44100)
  assert.equal(data.readUInt16LE(34), 16)
  assert.equal(data.readUInt32LE(40), 8)
  assert.deepEqual(
    [44, 46, 48, 50].map((i) => data.readInt16LE(i)),
    [32767, 16384, 0, -16383],
  )
})
