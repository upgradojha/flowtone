// Measure the complete decoded cue before it can play. Exclude leading silence,
// quiet gaps and codec noise from the speech average. Leave headroom for peaks.
export function cueGain(buffer, musicRms = 0) {
  const block = Math.max(1, Math.round(buffer.sampleRate * 0.02))
  const frames = new Float64Array(Math.ceil(buffer.length / block))
  let peak = 0,
    highest = 0
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const samples = buffer.getChannelData(ch)
    for (let i = 0; i < samples.length; i++) {
      const v = samples[i]
      if (!Number.isFinite(v)) return 0
      peak = Math.max(peak, Math.abs(v))
      frames[Math.floor(i / block)] += v * v
    }
  }
  if (peak < 0.0005) return 0
  for (let i = 0; i < frames.length; i++) {
    frames[i] /= buffer.numberOfChannels * Math.min(block, buffer.length - i * block)
    highest = Math.max(highest, frames[i])
  }
  let energy = 0,
    count = 0
  for (const power of frames)
    if (power >= Math.max(0.000001, highest * 0.01)) {
      energy += power
      count++
    }
  if (!count) return 0
  const target = musicRms > 0 ? Math.min(0.08, Math.max(0.022, musicRms * 0.92)) : 0.065
  return Math.min(3, target / Math.sqrt(energy / count), 0.4 / peak)
}
export function deviceGain(s, muted = false) {
  if (muted) return 0
  return (
    0.18 * Math.min(1, Math.max(0, s.master / 100)) * Math.min(1, Math.max(0, s.voiceVolume / 100))
  )
}
