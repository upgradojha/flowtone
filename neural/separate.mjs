// Deezer two-stem Spleeter. Stereo magnitudes are laid out as [2,1,time,freq].
// Keep only the interior of each prediction. Neighbouring outputs overlap by 2048 samples.
import * as ort from './ort.wasm.bundle.min.mjs'
const N = 4096,
  H = 1024,
  T = 64,
  F = 1024,
  size = F * T,
  margin = 12 * H
export const stride = 40 * H,
  overlap = 2 * H,
  span = (T + 3) * H,
  rate = 44100
const windowing = Float32Array.from(
  { length: N },
  (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N),
)
const cosine = Float32Array.from({ length: N / 2 }, (_, i) => Math.cos((2 * Math.PI * i) / N))
const sine = Float32Array.from({ length: N / 2 }, (_, i) => Math.sin((2 * Math.PI * i) / N))
const order = new Uint16Array(N)
for (let k = 0; k < N; k++) for (let j = 1; j < N; j *= 2) order[k] = order[k] * 2 + Number(!!(k & j))
function fft(a, b, inverse = false) {
  for (let i = 0; i < N; i++) {
    const j = order[i]
    if (j > i) {
      let tmp = a[i]
      a[i] = a[j]
      a[j] = tmp
      tmp = b[i]
      b[i] = b[j]
      b[j] = tmp
    }
  }
  for (let step = 1; step < N; step *= 2) {
    const inc = N / (step * 2)
    for (let start = 0; start < N; start += step * 2) {
      for (let k = start, j = 0; k < start + step; k++, j += inc) {
        const p = k + step,
          x = cosine[j],
          y = inverse ? sine[j] : -sine[j]
        const u = a[p] * x - b[p] * y,
          v = a[p] * y + b[p] * x
        a[p] = a[k] - u
        b[p] = b[k] - v
        a[k] += u
        b[k] += v
      }
    }
  }
}
export async function loadModels(read, quality = true) {
  ort.env.wasm.numThreads = 1
  ort.env.wasm.proxy = false
  ort.env.wasm.wasmBinary = await read('ort-wasm-simd-threaded.wasm')
  const open = async (file) =>
    ort.InferenceSession.create(new Uint8Array(await read(file)), {
      executionProviders: ['wasm'],
      graphOptimizationLevel: 'all',
    })
  const extra = quality ? await open('umxhq.onnx') : null
  const bins = N / 2 + 1
  const spectrum = new Float32Array(2 * bins * T)
  const full = new ort.Tensor('float32', spectrum, [1, 2, bins, T])
  const voice = await open('vocals.onnx')
  const band = await open('backing.onnx')
  // Workers serialize requests, allowing the same scratch buffers for every source.
  const magnitudes = new Float32Array(size * 2),
    real = new Float32Array(T * bins * 2),
    imag = new Float32Array(T * bins * 2)
  const a = new Float32Array(N),
    b = new Float32Array(N)
  const x = new ort.Tensor('float32', magnitudes, [2, 1, T, F])
  return async function separate(input) {
    if (input.length !== span * 2) throw Error('Unexpected stereo block size')
    for (let ch = 0; ch < 2; ch++)
      for (let frame = 0; frame < T; frame++) {
        const pos = ch * span + frame * H,
          offset = ch * size + frame * F
        for (let k = 0; k < N; k++) a[k] = input[pos + k] * windowing[k]
        b.fill(0)
        fft(a, b)
        for (let k = 0; k < (extra ? bins : F); k++) {
          const j = (ch * T + frame) * bins + k
          real[j] = a[k]
          imag[j] = b[k]
          const mag = Math.sqrt(a[k] * a[k] + b[k] * b[k])
          if (extra) spectrum[(ch * bins + k) * T + frame] = mag
          if (k < F) magnitudes[offset + k] = mag
        }
      }
    if (extra) {
      // Reduce the influence of hard-panned backing in the second model only.
      for (let j = 0; j < T * bins; j++) {
        const sibling = j + T * bins
        const x = real[j],
          y = imag[j],
          xr = real[sibling],
          yr = imag[sibling]
        const q = (j % bins) * T + Math.floor(j / bins)
        const mid = Math.hypot(x + xr, y + yr) * 0.5
        spectrum[q] = mid
        spectrum[q + T * bins] = mid
      }
    }
    const unmix = extra ? (await extra.run({ magnitude: full })).vocals_magnitude : null
    // Narrow just the model input to reduce its bias toward centre-panned voices.
    // Both original complex spectra stay intact for stereo reconstruction.
    for (let i = 0; i < size; i++) {
      const adjust = 0.375 * (magnitudes[i + size] - magnitudes[i])
      magnitudes[i] += adjust
      magnitudes[i + size] -= adjust
    }
    const v = (await voice.run({ x })).y
    const m = (await band.run({ x })).y
    const len = stride + overlap
    // The second estimate biases ambiguous bins towards the muted stem.
    // Blend between the balanced and two aggressive estimates in the audio thread.
    const out = new Float32Array(6 * len)
    for (let ch = 0; ch < 2; ch++)
      for (let frame = 9; frame < 54; frame++) {
        const offset = ch * size + frame * F,
          pos = frame * H - margin
        const start = (ch * T + frame) * bins
        const limit = extra ? bins : F
        // Combine independent estimates before applying the requested level of bleed reduction.
        for (let k = 0; k < limit; k++) {
          const i = offset + k
          const q = (ch * bins + k) * T + frame
          const estimate = extra ? Math.max(0, Math.min(1, unmix.data[q] / (spectrum[q] + 1e-7))) : 0
          const ratio = k < F ? v.data[i] / (v.data[i] + m.data[i] + 1e-12) : estimate
          const midRatio = Math.min(
            1,
            spectrum[q] / (Math.hypot(real[start + k], imag[start + k]) + 1e-7),
          )
          const support = Math.min(estimate, ratio + 0.3)
          spectrum[q] = extra ? 0.35 * support * midRatio + 0.65 * ratio : ratio
        }
        for (let layer = 0; layer < 3; layer++) {
          const weight = layer === 0 ? 0.63 : layer === 1 ? 8 : 1 / 28
          a.fill(0)
          b.fill(0)
          for (let k = 0; k < limit; k++) {
            const i = start + k
            const ratio = spectrum[(ch * bins + k) * T + frame]
            const vv = ratio * ratio,
              bb = (1 - ratio) * (1 - ratio)
            const mask = vv / (vv + weight * bb + 1e-12)
            a[k] = real[i] * mask
            b[k] = imag[i] * mask
            if (k && k < N / 2) {
              a[N - k] = a[k]
              b[N - k] = -b[k]
            }
          }
          fft(a, b, true)
          const base = (layer * 2 + ch) * len + pos
          // Four 75%-overlapped Hann windows have a squared sum of 1.5.
          for (let k = Math.max(0, -pos), end = Math.min(N, len - pos); k < end; k++)
            out[base + k] += (a[k] * windowing[k]) / (N * 1.5)
        }
      }
    unmix?.dispose()
    v.dispose()
    m.dispose()
    for (let j = 0; j < out.length; j++)
      if (!Number.isFinite(out[j])) throw Error('Invalid separation output')
    return out
  }
}
