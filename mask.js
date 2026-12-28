// Short-time Fourier transform with a square-root Hann window and 50% overlap.
// An equal-phase, similar-level stereo bin is likely to be in the centre.
// The remaining signal is the exact complement of the estimate.
const N = 2048,
  H = N / 2
const win = new Float32Array(N),
  cos = new Float32Array(H),
  sin = new Float32Array(H),
  rev = new Uint16Array(N)
for (let i = 0; i < N; i++) {
  win[i] = Math.sin((Math.PI * i) / N)
  if (i < H) {
    cos[i] = Math.cos((2 * Math.PI * i) / N)
    sin[i] = Math.sin((2 * Math.PI * i) / N)
  }
  for (let bit = 1; bit < N; bit *= 2) rev[i] = (rev[i] << 1) | Number(!!(i & bit))
}
function fft(re, im, inv = false) {
  for (let i = 0; i < N; i++) {
    const j = rev[i]
    if (j > i) {
      let x = re[i]
      re[i] = re[j]
      re[j] = x
      x = im[i]
      im[i] = im[j]
      im[j] = x
    }
  }
  for (let span = 1; span < N; span *= 2) {
    for (let k = 0; k < N; k += span * 2) {
      for (let j = k, f = 0; j < k + span; j++, f += H / span) {
        const p = j + span,
          a = cos[f],
          b = inv ? sin[f] : -sin[f]
        const x = re[p] * a - im[p] * b,
          y = re[p] * b + im[p] * a
        re[p] = re[j] - x
        im[p] = im[j] - y
        re[j] += x
        im[j] += y
      }
    }
  }
}
// The long path delays the original by exactly the same number of samples as
// the model output. A late prediction can use the time-aligned fast mask.
// Keep ML off the audio thread. Message traffic is limited to one packet per stride.
const CHUNK = 40 * 1024,
  OVERLAP = 2048,
  OUTPUT = CHUNK + OVERLAP
const SPAN = 67 * 1024,
  LATENCY = 92 * 1024,
  PREFIX = 12 * 1024
class LiveAI {
  constructor(port, epoch) {
    this.port = port
    this.epoch = epoch
    this.time = 0
    this.at = PREFIX
    this.index = 0
    this.next = 0
    this.inL = new Float32Array(SPAN)
    this.inR = new Float32Array(SPAN)
    this.L = new Float32Array(LATENCY)
    this.R = new Float32Array(LATENCY)
    this.fast = new Float32Array(LATENCY)
    this.results = new Map()
    this.blend = 0
    this.wasLate = false
  }
  submit() {
    const index = this.index++
    let silent = true
    for (let i = 0; i < SPAN; i++) {
      if (this.inL[i] !== 0 || this.inR[i] !== 0) {
        silent = false
        break
      }
    }
    if (silent) this.results.set(index, null)
    else {
      const input = new Float32Array(SPAN * 2)
      input.set(this.inL)
      input.set(this.inR, SPAN)
      this.port.postMessage({ type: 'predict', index, epoch: this.epoch, input }, [input.buffer])
    }
    this.inL.copyWithin(0, CHUNK)
    this.inR.copyWithin(0, CHUNK)
    this.at = SPAN - CHUNK
  }
  accept({ epoch, index, result }) {
    if (this.epoch === epoch && index >= this.next && result?.length === OUTPUT * 6)
      this.results.set(index, result)
  }
  read(packet, i, ch) {
    const k = i + OUTPUT * ch
    const center = packet[k]
    const alternate = packet[k + (this.blend < 0 ? 2 : 4) * OUTPUT]
    return center + Math.abs(this.blend) * (alternate - center)
  }
  run(l, r, estimate, vocals, backing, j, target) {
    const n = this.time++,
      p = n % LATENCY
    this.inL[this.at] = l
    this.inR[this.at] = r
    if (++this.at === SPAN) this.submit()
    const left = this.L[p],
      right = this.R[p]
    this.L[p] = l
    this.R[p] = r
    // Fast estimates lag the incoming dry samples by one FFT window.
    this.fast[(p + LATENCY - N) % LATENCY] = estimate
    this.blend += (target - this.blend) * 0.003
    if (n < LATENCY) {
      vocals[0][j] = vocals[1][j] = backing[0][j] = backing[1][j] = 0
      return
    }
    const i = (n - LATENCY) % CHUNK
    if (i === 0) {
      this.previous = this.packet
      this.packet = this.results.get(this.next)
      this.results.delete(this.next++)
      const late = this.packet === undefined
      if (late !== this.wasLate || this.next === 1) {
        this.wasLate = late
        this.port.postMessage({ type: 'timing', late, epoch: this.epoch })
      }
    }
    for (let ch = 0; ch < 2; ch++) {
      let v = this.packet ? this.read(this.packet, i, ch) : this.fast[p]
      if (i < OVERLAP && this.previous) {
        const prior = this.read(this.previous, CHUNK + i, ch)
        v = prior + (v - prior) * (i / OVERLAP)
      }
      vocals[ch][j] = v
      backing[ch][j] = (ch ? right : left) - v
    }
  }
}
class Split extends AudioWorkletProcessor {
  constructor() {
    super()
    this.i = 0
    this.left = new Float32Array(N)
    this.right = new Float32Array(N)
    this.mid = new Float32Array(N)
    this.mi = new Float32Array(N)
    this.side = new Float32Array(N)
    this.si = new Float32Array(N)
    this.vocal = new Float32Array(N)
    this.mask = new Float32Array(H + 1)
    this.band = Float32Array.from(this.mask, (_, i) => {
      const hz = (i * sampleRate) / N
      return Math.max(0, Math.min(1, (hz - 75) / 95, (11500 - hz) / 4200))
    })
    this.closed = false
    this.target = 0
    this.port.onmessage = ({ data }) => {
      if (data === 'close') {
        this.closed = true
        this.ai = null
        return
      }
      if (data.type === 'chunk') {
        this.ai?.accept(data)
        return
      }
      if (data.type === 'config') {
        this.target = data.target
        if (data.epoch !== this.epoch) {
          this.epoch = data.epoch
          this.ai = data.enabled ? new LiveAI(this.port, data.epoch) : null
          this.left.fill(0)
          this.right.fill(0)
          this.vocal.fill(0)
          this.mask.fill(0)
          this.i = 0
        }
      }
    }
  }
  frame() {
    const { left, right, mid, mi, side, si, vocal, band, mask } = this
    for (let i = 0; i < N; i++) {
      mid[i] = (left[i] + right[i]) * 0.5 * win[i]
      side[i] = (left[i] - right[i]) * 0.5 * win[i]
    }
    mi.fill(0)
    si.fill(0)
    fft(mid, mi)
    fft(side, si)
    for (let k = 0; k <= H; k++) {
      const m = mid[k] * mid[k] + mi[k] * mi[k],
        d = side[k] * side[k] + si[k] * si[k]
      const ratio = m / (m + 6 * d + 1e-12)
      mask[k] += (band[k] * ratio * ratio - mask[k]) * 0.72
    }
    for (let i = 0; i < N; i++) {
      const k = i > H ? N - i : i
      const gain = (mask[k] * 2 + mask[Math.max(0, k - 1)] + mask[Math.min(H, k + 1)]) * 0.25
      mid[i] *= gain
      mi[i] *= gain
    }
    fft(mid, mi, true)
    for (let i = 0; i < H; i++) {
      vocal[i] = vocal[i + H] + (mid[i] * win[i]) / N
      vocal[i + H] = (mid[i + H] * win[i + H]) / N
    }
  }
  process([input], [vocals, backing]) {
    if (this.closed) return false
    const [l, r = l] = input
    for (let j = 0; j < vocals[0].length; j++) {
      const k = this.i,
        v = this.vocal[k]
      if (this.ai) this.ai.run(l?.[j] || 0, r?.[j] || 0, v, vocals, backing, j, this.target)
      else {
        vocals[0][j] = vocals[1][j] = v
        backing[0][j] = this.left[k] - v
        backing[1][j] = this.right[k] - v
      }
      this.left[k] = this.left[k + H]
      this.right[k] = this.right[k + H]
      this.left[k + H] = l?.[j] || 0
      this.right[k + H] = r?.[j] || 0
      if (++this.i === H) {
        this.frame()
        this.i = 0
      }
    }
    return true
  }
}
registerProcessor('centre-split', Split)
