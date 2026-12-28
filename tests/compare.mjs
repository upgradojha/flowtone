// Reproducible local quality check. Requires ffmpeg with its flite filter.
// The fixture contains only synthetic speech, stationary tones and test pulses.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import vm from 'node:vm'
import { loadModels } from '../neural/separate.mjs'
const synth = execFileSync(
  'ffmpeg',
  [
    '-v',
    'error',
    '-f',
    'lavfi',
    '-i',
    "flite=text='Welcome Prashant. Let us take a break. Stretch your arms and give your eyes a rest. Now come back to your topic and start a new question.':voice=slt",
    '-ar',
    '44100',
    '-f',
    'f32le',
    'pipe:1',
  ],
  { maxBuffer: 4e6 },
)
const samples = new Float32Array(synth.buffer, synth.byteOffset, synth.byteLength / 4)
const n = samples.length
let seed = 71
const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 3.46
function reed(f, t) {
  let y = 0
  for (let i = 1; i <= 8; i++)
    y += Math.cos(2 * Math.PI * i * f * t + Math.sin(2 * Math.PI * t * i * 0.07)) / i ** 1.05
  return y
}
const dry = Float32Array.from(samples, (_, i) => {
  const t = i / 44100,
    p = t % 0.57
  const thump =
    0.7 * Math.sin(2 * Math.PI * (63 * p + 5 * (1 - Math.exp(-45 * p)))) * Math.exp(-15 * p)
  return (
    0.17 * Math.cos(t * 2 * Math.PI * 87) +
    0.18 * reed(247, t) +
    thump +
    noise() * 0.13 * Math.exp(-45 * ((t + 0.014) % 0.285))
  )
})
const side = Float32Array.from(samples, (_, i) => 0.07 * reed(381, i / 44100))
function normalize(x) {
  const g = 0.094 / Math.sqrt(x.reduce((a, b) => a + b * b, 0) / x.length)
  return x.map((z) => z * g)
}
const voice = normalize(samples),
  music = normalize(dry)
const hq = !process.argv.includes('--mini')
const predict = await loadModels(
  (name) => readFile(new URL('../neural/' + name, import.meta.url)),
  hq,
)
let Processor
vm.runInNewContext(readFileSync(new URL('../mask.js', import.meta.url), 'utf8'), {
  sampleRate: 44100,
  registerProcessor: (name, klass) => {
    Processor = klass
  },
  AudioWorkletProcessor: class {
    port = {}
  },
})
// Score estimates relative to known dry sources. Both the remaining source
// and any artifacts contribute to the denominator.
function score(reference, estimate) {
  let dot = 0,
    power = 0,
    energy = 0
  for (let i = 0; i < 2 * n; i++) {
    dot += reference[i] * estimate[i]
    power += reference[i] ** 2
    energy += estimate[i] ** 2
  }
  const useful = (dot * dot) / power
  return 10 * Math.log10(useful / Math.max(energy - useful, 1e-20))
}
const channels = () => [new Float32Array(128), new Float32Array(128)]
async function run(input, target, ai, cache) {
  const split = new Processor()
  const delay = ai ? 92 * 1024 : 2048
  const vocals = new Float32Array(2 * n),
    backing = new Float32Array(2 * n)
  const block = channels(),
    v = channels(),
    b = channels()
  let pending
  split.port.postMessage = (d) => {
    if (d.type === 'predict') pending = d
  }
  split.port.onmessage({ data: { type: 'config', epoch: 1, enabled: ai, target } })
  let error = 0
  for (let i = 0; i < n + delay; i += 128) {
    for (let c = 0; c < 2; c++)
      for (let j = 0; j < 128; j++) block[c][j] = i + j < n ? input[c * n + i + j] : 0
    split.process([block], [v, b])
    if (pending) {
      const { index, epoch, input } = pending
      if (!cache[index]) cache[index] = await predict(input)
      split.port.onmessage({ data: { type: 'chunk', epoch, index, result: cache[index] } })
      pending = null
    }
    if (i < delay) continue
    for (let c = 0; c < 2; c++)
      for (let j = 0; j < 128 && i + j - delay < n; j++) {
        const k = c * n + i + j - delay
        vocals[k] = v[c][j]
        backing[k] = b[c][j]
        error = Math.max(error, Math.abs(vocals[k] + backing[k] - input[k]))
      }
  }
  assert.ok(error < 1e-6, 'loss of alignment')
  return { vocals, backing }
}
for (const tag of ['mono', 'stereo', 'panned']) {
  const v = new Float32Array(n * 2),
    b = new Float32Array(n * 2)
  for (let i = 0; i < n; i++) {
    v[i] = voice[i] * (tag === 'mono' ? 1 : tag === 'stereo' ? 0.94 : 0.6)
    v[i + n] = voice[i] * (tag === 'mono' ? 1 : tag === 'stereo' ? 1.06 : 1.22)
    b[i] = music[i] + (tag === 'mono' ? 0 : side[i])
    b[i + n] = music[i] - (tag === 'mono' ? 0 : side[i])
  }
  const mix = v.map((x, i) => x + b[i]),
    cache = []
  const fast = await run(mix, 0, false, cache)
  const aiVocals = await run(mix, -0.6, true, cache),
    aiInst = await run(mix, 0.6, true, cache)
  const baseline = [score(v, fast.vocals), score(b, fast.backing)]
  const after = [score(v, aiVocals.vocals), score(b, aiInst.backing)]
  console.log(
    tag,
    'SI-SDR dB (vocal / backing). Fast:',
    baseline.map((x) => x.toFixed(2)),
    hq ? 'HQ:' : 'Mini:',
    after.map((x) => x.toFixed(2)),
  )
  for (const i of [0, 1])
    assert.ok(after[i] > baseline[i], 'expected better separation in this controlled test')
}
