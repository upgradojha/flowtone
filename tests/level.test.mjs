import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { cueGain, deviceGain } from '../speech-level.mjs'

const code = readFileSync(new URL('../level.js', import.meta.url), 'utf8')
function make(name, rate = 44100) {
  const processors = {}
  runInNewContext(code, {
    sampleRate: rate,
    AudioWorkletProcessor: class {
      port = {
        postMessage: (data) => {
          this.reported = data
        },
      }
    },
    registerProcessor: (name, Ctor) => (processors[name] = Ctor),
  })
  const node = new processors[name]()
  node.configure = (data) => node.port.onmessage({ data })
  return node
}
const stereo = (a, b = a) => [new Float32Array(128).fill(a), new Float32Array(128).fill(b)]
function feed(node, src, count) {
  const out = src.map(() => stereo(0))
  for (let i = 0; i < count; i++) assert.ok(node.process(src, out))
  return out
}
const close = (x, y, tolerance = 0.0005) => assert.ok(Math.abs(x - y) < tolerance, x + ' vs ' + y)
for (const rate of [44100, 48000]) {
  test(
    'Final output at ' + rate + ' Hz matches quiet and loud mixes with one linked stereo gain',
    () => {
      const node = make('flowtone-output', rate)
      for (const volume of [0.04, 0.5, 0.04]) {
        const [[left, right]] = feed(node, [stereo(volume, -volume / 2)], 1600)
        close(Math.sqrt((left[127] ** 2 + right[127] ** 2) / 2), 0.09)
        close(right[127], -left[127] / 2)
        close(node.reported.rms, 0.09)
      }
    },
  )
}
test('Boost and peaks stay bounded. Mute and true silence stay silent', () => {
  const node = make('flowtone-output')
  const [[quiet]] = feed(node, [stereo(0.01)], 1400)
  assert.ok(quiet.every((x) => x <= 0.04001))
  const [[loud]] = feed(node, [stereo(3)], 1)
  assert.ok(loud.every((x) => x <= 0.84001))
  const [[silent]] = feed(node, [stereo(0)], 250)
  assert.ok(silent.every((x) => x === 0))
  assert.equal(node.reported.rms, 0)
  node.configure({ enabled: false })
  const [[raw]] = feed(node, [stereo(0.66)], 300)
  close(raw[127], 0.66)
})
test('Solo fill is off by default, waits for a sustained gap and fades back in either direction', () => {
  for (const voice of [0, 1]) {
    const node = make('flowtone-level')
    const absent = stereo(0),
      present = stereo(0.25)
    const inputs = voice ? [present, absent] : [absent, present]
    const config = { vocal: voice ? 0 : 100, backing: voice ? 100 : 0, enabled: true }
    assert.equal(feed(node, inputs, 200)[voice][0][127], 0)
    node.configure(config)
    assert.equal(feed(node, inputs, 60)[voice][0][127], 0)
    close(feed(node, inputs, 350)[voice][0][127], 0.08)
    assert.equal(node.reported.filling, true)
    close(feed(node, [present, present], 130)[voice][0][127], 0.25)
    assert.equal(node.reported.filling, false)
    node.configure({ ...config, enabled: false })
    assert.equal(feed(node, inputs, 250)[voice][0][127], 0)
  }
})
const buffer = (data) => ({
  length: data.length,
  numberOfChannels: 1,
  sampleRate: 48000,
  getChannelData: () => data,
})
test('Voice clips are pre-measured, matched to music, capped on peaks and immune to padding', () => {
  for (const amplitude of [0.04, 0.78]) {
    const samples = new Float32Array(48000)
    samples.fill(amplitude, 9600, 38400)
    const clip = buffer(samples)
    close(amplitude * cueGain(clip, 0.09), 0.08)
    close(amplitude * cueGain(clip, 0.04), 0.0368)
    close(amplitude * cueGain(clip, 0), 0.065)
    samples[23000] = 1
    assert.ok(cueGain(clip, 0.09) <= 0.4)
  }
  assert.equal(cueGain(buffer(new Float32Array(10000))), 0)
  assert.equal(cueGain(buffer(Float32Array.of(NaN))), 0)
  assert.ok(cueGain(buffer(new Float32Array(48000).fill(0.004))) <= 3)
})
test('Device fallback scales with both sliders and obeys mute', () => {
  const voice = { master: 100, voiceVolume: 100 }
  close(deviceGain(voice), 0.18)
  close(deviceGain({ master: 50, voiceVolume: 50 }), 0.045)
  assert.equal(deviceGain(voice, true), 0)
  assert.equal(deviceGain({ ...voice, master: 0 }), 0)
  assert.equal(deviceGain({ ...voice, voiceVolume: 0 }), 0)
})
