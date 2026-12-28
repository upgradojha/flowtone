// Only independent noise and three aggregate measurements enter this generator.
export const colors = {
  Shore: [340, 0.084, 0.48],
  Mist: [1350, 0.18, 0.34],
  Ember: [200, 0.049, 0.59],
}

export function textureGraph(ctx, [cut, rate, amount]) {
  const sources = []
  const mod = (frequency, depth, param) => {
    const o = new OscillatorNode(ctx, { frequency })
    o.connect(new GainNode(ctx, { gain: depth })).connect(param)
    o.start()
    sources.push(o)
  }
  const buffer = ctx.createBuffer(2, ctx.sampleRate * 7, ctx.sampleRate)
  for (let i = 0; i < 2; i++) {
    const a = buffer.getChannelData(i)
    let deep = 0
    for (let j = 0; j < a.length; j++) {
      const x = Math.random() * 2 - 1
      deep = (deep + 0.035 * x) / 1.014
      a[j] = x * 0.28 + deep * 0.88
    }
    // Crossfade a short section of the tail into the lead-in for a quiet loop point.
    const edge = Math.floor(ctx.sampleRate * 0.08)
    for (let j = 0; j < edge; j++) {
      const k = a.length - edge + j,
        alpha = j / edge
      a[k] = a[k] * (1 - alpha) + a[j] * alpha
    }
  }
  const breeze = new AudioBufferSourceNode(ctx, { buffer, loop: true, loopStart: 0.08 })
  const low = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: cut, Q: 0.66 })
  const high = new BiquadFilterNode(ctx, { type: 'highpass', frequency: 58 })
  const pan = new StereoPannerNode(ctx)
  const fader = new GainNode(ctx, { gain: 0 }),
    swell = new GainNode(ctx, { gain: 1 - amount / 2 })
  mod(rate, amount / 2, swell.gain)
  mod(rate * 0.43, cut * 0.37, low.frequency)
  mod(0.037, 0.29, pan.pan)
  breeze.connect(high).connect(low).connect(swell).connect(pan).connect(fader)
  breeze.start()
  return { fader, sources: [breeze, ...sources] }
}

export function encodeWav(buffer) {
  const n = buffer.length
  const bytes = new ArrayBuffer(44 + 4 * n),
    v = new DataView(bytes)
  const tag = (pos, text) => {
    for (let i = 0; i < text.length; i++) v.setUint8(pos + i, text.charCodeAt(i))
  }
  const word = (pos, x) => v.setUint16(pos, x, true),
    long = (pos, x) => v.setUint32(pos, x, true)
  tag(0, 'RIFF')
  long(4, 36 + n * 4)
  tag(8, 'WAVE')
  tag(12, 'fmt ')
  long(16, 16)
  word(20, 1)
  word(22, 2)
  long(24, buffer.sampleRate)
  long(28, buffer.sampleRate * 4)
  word(32, 4)
  word(34, 16)
  tag(36, 'data')
  long(40, n * 4)
  for (let c = 0; c < 2; c++) {
    const channel = buffer.getChannelData(c)
    for (let i = 0; i < n; i++) {
      v.setInt16(44 + 4 * i + 2 * c, Math.round(Math.min(1, Math.max(-1, channel[i])) * 32767), true)
    }
  }
  return new Blob([bytes], { type: 'audio/wav' })
}

export async function renderTexture(profile, mix, seconds = 60) {
  const rate = 44100
  const ctx = new OfflineAudioContext(2, rate * seconds, rate)
  const { fader } = textureGraph(ctx, profile)
  const volume = new GainNode(ctx, { gain: 1 - mix.pulse / 220 })
  const lfo = new OscillatorNode(ctx, { frequency: mix.speed, type: mix.shape || 'sine' })
  lfo.connect(new GainNode(ctx, { gain: mix.pulse / 220 })).connect(volume.gain)
  lfo.start()
  fader.connect(volume).connect(ctx.destination)
  fader.gain.setValueAtTime(0, 0)
  fader.gain.linearRampToValueAtTime(0.85, 1)
  fader.gain.setValueAtTime(0.85, seconds - 2)
  fader.gain.linearRampToValueAtTime(0, seconds)
  return encodeWav(await ctx.startRendering())
}
