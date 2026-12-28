// A stereo-linked envelope follower per source. Both inputs have the same delay.
// It runs before the user's stem levels, EQ, break gate, master and speech ducking.
class GapFill extends AudioWorkletProcessor {
  constructor() {
    super()
    this.index = -1
    this.floor = 0
    this.reset()
    this.port.onmessage = ({ data }) => {
      if (data === 'close') {
        this.closed = true
        return
      }
      if (data === 'reset') {
        this.reset()
        return
      }
      const a = data.vocal,
        b = data.backing,
        top = Math.max(a, b)
      const ratio = top > 0 ? Math.min(a, b) / top : 1
      const which = data.enabled && ratio < 0.2 ? (a > b ? 0 : 1) : -1
      if (which !== this.index) this.reset()
      this.index = which
      this.floor = Math.max(0, 0.32 - ratio)
    }
  }
  reset() {
    this.blend = 0
    this.quiet = 0
    this.signal = 0
    this.other = 0
    this.filling = false
    this.report(false)
  }
  report(active) {
    if (this.active === active) return
    this.active = active
    this.port.postMessage({ filling: active })
  }
  process(inputs, outputs) {
    if (this.closed) return false
    const selected = this.index
    const n = outputs[0][0].length
    for (let i = 0; i < 2; i++) {
      const x = inputs[i]
      for (let ch = 0; ch < 2; ch++) {
        const data = x[ch] || x[0]
        if (data) outputs[i][ch].set(data)
        else outputs[i][ch].fill(0)
      }
    }
    if (selected < 0) return true
    const a = outputs[selected],
      b = outputs[1 - selected]
    let x = 0,
      y = 0
    for (let ch = 0; ch < 2; ch++) {
      const v = a[ch],
        m = b[ch]
      for (let j = 0; j < n; j++) {
        x += v[j] * v[j]
        y += m[j] * m[j]
      }
    }
    const dt = n / sampleRate,
      alpha = 1 - Math.exp(-dt / 0.065)
    this.signal += (x / (2 * n) - this.signal) * alpha
    this.other += (y / (2 * n) - this.other) * alpha
    const ref = Math.sqrt(this.other)
    const ratio = Math.sqrt(this.signal) / (ref + 1e-8)
    // Require sustained absence, and a real opposite signal. Ignore a brief breath,
    // the noise floor, silence between tracks and isolated transients.
    if (ref > 0.003 && ratio < 0.105) this.quiet += dt
    else this.quiet = 0
    if (this.quiet > 0.24) this.filling = true
    if (ref < 0.002 || ratio > 0.19 || x > y * 0.095) this.filling = false
    const desired = this.filling ? this.floor : 0
    const fill =
      this.blend + (desired - this.blend) * (1 - Math.exp(-dt / (this.filling ? 0.115 : 0.033)))
    const step = (fill - this.blend) / n
    for (let ch = 0; ch < 2; ch++) {
      let c = this.blend
      for (let j = 0; j < n; j++) {
        c += step
        a[ch][j] += b[ch][j] * c
      }
    }
    this.blend = fill
    this.report(fill > 0.025)
    return true
  }
}
registerProcessor('flowtone-level', GapFill)

// One linked gain for the combined mix, after every stem, EQ, texture and effect.
// Master, mute, intentional break fades and voice ducking remain downstream.
class FinalLevel extends AudioWorkletProcessor {
  constructor() {
    super()
    this.enabled = true
    this.power = 0
    this.gain = 1
    this.peak = 0
    this.quiet = 0
    this.untilReport = 0
    this.port.onmessage = ({ data }) => {
      this.enabled = data.enabled
    }
  }
  process([src], [out]) {
    const n = out[0].length
    const dt = n / sampleRate
    let power = 0,
      peak = 0
    for (let ch = 0; ch < 2; ch++) {
      const x = src[ch] || src[0]
      if (!x) continue
      for (let i = 0; i < n; i++) {
        const v = x[i]
        power += v * v
        peak = Math.max(peak, Math.abs(v))
      }
    }
    power /= 2 * n
    const memory = power > this.power ? 0.04 : 0.3
    this.power += (power - this.power) * (1 - Math.exp(-dt / memory))
    this.peak = Math.max(peak, this.peak * Math.exp(-dt / 0.24))
    this.quiet = power < 0.00000225 ? this.quiet + dt : 0
    const rms = Math.sqrt(this.power)
    let target = 1
    if (this.enabled && this.quiet < 0.16 && rms > 0.002) {
      target = Math.min(4, Math.max(0.06, 0.09 / rms))
      if (rms < 0.008) target = Math.min(target, 1 + (3 * (rms - 0.002)) / 0.006)
      target = Math.min(target, 0.8 / (this.peak + 1e-9))
    }
    const rate = !this.enabled ? 0.025 : target < this.gain ? 0.035 : 0.42
    const smooth = this.gain + (target - this.gain) * (1 - Math.exp(-dt / rate))
    const cap = this.enabled ? 0.84 / (peak + 1e-9) : Infinity
    const from = Math.min(this.gain, cap),
      to = Math.min(smooth, cap)
    const step = (to - from) / n
    for (let ch = 0; ch < 2; ch++) {
      const x = src[ch] || src[0]
      if (!x) {
        out[ch].fill(0)
        continue
      }
      let g = from
      for (let i = 0; i < n; i++) {
        g += step
        out[ch][i] = x[i] * g
      }
    }
    this.gain = to
    this.untilReport -= n
    if (this.untilReport <= 0) {
      this.untilReport = sampleRate / 5
      this.port.postMessage({ rms: this.quiet > 0.2 ? 0 : rms * to, gain: to })
    }
    return true
  }
}
registerProcessor('flowtone-output', FinalLevel)
