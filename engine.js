import { cueGain } from './speech-level.mjs'
import { colors, textureGraph } from './textures.mjs'
import { clamp, defaults, idle } from './core.mjs'

const ctx = new AudioContext({ latencyHint: 'interactive', sampleRate: 44100 })
const now = () => ctx.currentTime
const ramp = (param, target, time = 0.025) => param.setTargetAtTime(target, now(), time)
const gain = (value = 1) => new GainNode(ctx, { gain: value })
const filter = (type, frequency, Q = 0.72) => new BiquadFilterNode(ctx, { type, frequency, Q })
const pipe = (...nodes) => {
  for (let i = 1; i < nodes.length; i++) nodes[i - 1].connect(nodes[i])
  return nodes[0]
}
const lfo = (rate, amount, param) => {
  const oscillator = new OscillatorNode(ctx, { frequency: rate }),
    depth = gain(amount)
  pipe(oscillator, depth, param)
  oscillator.start()
  return { oscillator, depth }
}
const vocal = gain(),
  backing = gain(),
  sourceBus = gain(),
  texture = gain(0),
  dry = gain(),
  echo = gain(0)
const body = filter('lowshelf', 310),
  clarity = filter('peaking', 2400),
  air = filter('highshelf', 6500)
const bass = filter('lowshelf', 190),
  mids = filter('peaking', 1300),
  highs = filter('highshelf', 5000)
const width = ctx.createChannelSplitter(2),
  combine = ctx.createChannelMerger(2)
const straight = [gain(), gain()],
  cross = [gain(0), gain(0)]
pipe(vocal, body, clarity, air, sourceBus)
pipe(backing, bass, mids, highs, width)
for (let i = 0; i < 2; i++) {
  width.connect(straight[i], i)
  width.connect(cross[i], i)
  straight[i].connect(combine, 0, i)
  cross[i].connect(combine, 0, 1 - i)
}
combine.connect(sourceBus)
const gate = gain(),
  master = gain(),
  duck = gain(),
  sum = gain(),
  mix = gain()
const meter = ctx.createAnalyser(),
  inputMeter = ctx.createAnalyser()
meter.fftSize = 1024
inputMeter.fftSize = 2048
// An explicit ceiling avoids the automatic make-up gain of a compressor.
// Keep ordinary samples linear, then round peaks off before the shared master.
const curve = Float32Array.from({ length: 8193 }, (_, i) => {
  const x = i / 4096 - 1
  return Math.abs(x) <= 0.7 ? x : Math.sign(x) * (0.7 + 0.18 * Math.tanh((Math.abs(x) - 0.7) / 0.18))
})
const limiter = new WaveShaperNode(ctx, { curve })
const rhythm = lfo(4, 0, dry.gain)
const musicBus = gain(),
  coachBus = gain()
pipe(sourceBus, mix, dry, musicBus, gate, duck, sum, limiter, master, meter, ctx.destination)
coachBus.connect(sum)
texture.connect(mix)
const delay = new DelayNode(ctx, { delayTime: 0.29 }),
  feedback = gain(0.26)
pipe(mix, delay, filter('lowpass', 2600), echo, musicBus)
pipe(delay, feedback, delay)
const audioModule = ctx.audioWorklet.addModule('mask.js').catch((e) => e)
let levelReady = false,
  normalizer,
  musicRms = 0
const levelModule = audioModule
  .then(() => ctx.audioWorklet.addModule('level.js'))
  .then(() => {
    normalizer = new AudioWorkletNode(ctx, 'flowtone-output', {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [2],
      channelCount: 2,
      channelCountMode: 'explicit',
    })
    normalizer.port.onmessage = ({ data }) => {
      musicRms = data.rms
    }
    normalizer.port.postMessage({ enabled: settings.autoLevel !== false })
    normalizer.connect(gate)
    musicBus.connect(normalizer)
    musicBus.disconnect(gate)
    levelReady = true
  })
  .catch((e) => console.warn('Auto level unavailable', e.message))
const levelsBySource = new Set()
function updateLevel(node) {
  node.port.postMessage({
    enabled: !!settings.fillGaps,
    vocal: settings.mix.vocal,
    backing: settings.mix.backing,
  })
}
function addLevel() {
  if (!levelReady) return null
  const node = new AudioWorkletNode(ctx, 'flowtone-level', {
    numberOfInputs: 2,
    numberOfOutputs: 2,
    outputChannelCount: [2, 2],
    channelCount: 2,
    channelCountMode: 'explicit',
  })
  node.connect(vocal, 0)
  node.connect(backing, 1)
  node.port.onmessage = ({ data }) => {
    node.filling = data.filling
  }
  levelsBySource.add(node)
  updateLevel(node)
  return node
}
function removeLevel(node) {
  if (!node) return
  levelsBySource.delete(node)
  node.port.onmessage = null
  node.port.postMessage('close')
  node.disconnect()
}

const inputs = new Map()
let stems = null,
  scene = null,
  muted = false
let settings = defaults,
  timer = idle(),
  spoken,
  duckTimeout
// One shared inference worker. Every stream has independent delay, history and epochs.
// The audio thread keeps its fast mask as a sample-aligned safety net on late chunks.
const routes = new Map()
let nextRoute = 0,
  inference,
  inferenceState = 'idle',
  initTimer
const wantsAI = () => settings.separation !== 'fast' && ctx.sampleRate === 44100
function failed(reason) {
  console.warn('Flowtone separation:', reason)
  clearTimeout(initTimer)
  inference?.terminate()
  inference = null
  inferenceState = 'error'
  for (const entry of routes.values()) configure(entry)
}
function startWorker() {
  if (inference || !wantsAI() || inferenceState === 'error') return
  inferenceState = 'loading'
  try {
    const path = new URL('neural/runner.mjs', import.meta.url)
    if (settings.separation === 'mini') path.searchParams.set('mini', '1')
    const instance = new Worker(path, { type: 'module' })
    inference = instance
    initTimer = setTimeout(() => failed('Model initialization timeout'), 20000)
    instance.onerror = (e) => {
      if (inference === instance) failed(e.message)
    }
    instance.onmessage = ({ data }) => {
      if (inference !== instance) return
      if (data.type === 'error') return failed(data.error)
      if (data.type === 'ready') {
        clearTimeout(initTimer)
        inferenceState = 'ready'
        return
      }
      const entry = routes.get(data.id)
      if (!entry || entry.epoch !== data.epoch) return
      entry.pending = Math.max(0, entry.pending - 1)
      entry.split.port.postMessage(data, [data.result.buffer])
    }
  } catch (e) {
    failed(e.message)
  }
}
function configure(entry, force = false) {
  const enabled = wantsAI() && inferenceState !== 'error'
  if (force || entry.enabled !== enabled) {
    entry.epoch++
    entry.enabled = enabled
    entry.pending = 0
    entry.late = false
    entry.started = false
  }
  const { vocal, backing } = settings.mix
  const target =
    (((backing - vocal) / Math.max(vocal, backing, 1)) * clamp(settings.cleanup ?? 60, 0, 100)) / 100
  entry.split.port.postMessage({ type: 'config', epoch: entry.epoch, enabled, target })
}
function syncRoutes() {
  if (!routes.size || !wantsAI()) {
    clearTimeout(initTimer)
    inference?.terminate()
    inference = null
    inferenceState = 'idle'
  } else startWorker()
  for (const entry of routes.values()) configure(entry)
}
function statusAI() {
  if (stems && !stems.processor) return 'stems'
  if (!routes.size) return 'idle'
  if (!wantsAI()) return settings.separation === 'fast' ? 'fast' : 'error'
  if (inferenceState !== 'ready') return inferenceState
  const entries = Array.from(routes.values())
  if (entries.some((entry) => entry.late)) return 'late'
  return entries.some((entry) => entry.started) ? 'active' : 'buffering'
}
function apply(s = settings, t = timer) {
  const modeChanged = settings.separation !== s.separation
  const resumeAt = modeChanged && stems?.processor && stems.players.length ? position() : null
  if (modeChanged) {
    clearTimeout(initTimer)
    inference?.terminate()
    inference = null
    inferenceState = 'idle'
    for (const entry of routes.values()) entry.enabled = undefined
  }
  settings = s
  timer = t
  syncRoutes()
  if (resumeAt !== null) play(resumeAt)
  const m = s.mix
  normalizer?.port.postMessage({ enabled: settings.autoLevel !== false })
  for (const node of levelsBySource) updateLevel(node)
  ramp(coachBus.gain, s.voiceVolume / 100)
  for (const [effect, k] of [
    [body, 'body'],
    [clarity, 'clarity'],
    [air, 'air'],
    [bass, 'bass'],
    [mids, 'mids'],
    [highs, 'highs'],
  ])
    ramp(effect.gain, m[k])
  ramp(vocal.gain, m.vocal / 100)
  ramp(backing.gain, m.backing / 100)
  for (let i = 0; i < 2; i++) {
    ramp(straight[i].gain, (1 + m.width / 100) / 2)
    ramp(cross[i].gain, (1 - m.width / 100) / 2)
  }
  ramp(master.gain, muted ? 0 : s.master / 100)
  ramp(texture.gain, s.sceneVolume / 100, 0.12)
  if (rhythm.oscillator.type !== (m.shape || 'sine')) rhythm.oscillator.type = m.shape || 'sine'
  ramp(rhythm.oscillator.frequency, m.speed)
  ramp(rhythm.depth.gain, m.pulse / 220)
  ramp(dry.gain, 1 - m.pulse / 220)
  ramp(echo.gain, m.space * 0.0035)
  const rest = t.phase === 'break' || t.phase === 'done' || t.paused || t.phase === 'waiting'
  const level =
    t.phase === 'waiting' || t.timedOut || t.awayAt != null
      ? 0
      : rest
        ? { lower: 0.2, silent: 0, keep: 1 }[s.breakMode]
        : 1
  ramp(gate.gain, level, 0.24)
}
function stopStems() {
  if (!stems) return
  const node = stems.level || stems.processor?.level
  node?.port.postMessage('reset')
  clearTimeout(stems.tail)
  if (stems.processor) configure(routes.get(stems.processor.routeId), true)
  for (const player of stems.players) {
    player.onended = null
    player.stop()
    player.disconnect()
  }
  stems.players = []
}
function splitSource() {
  const split = new AudioWorkletNode(ctx, 'centre-split', {
    numberOfInputs: 1,
    numberOfOutputs: 2,
    outputChannelCount: [2, 2],
  })
  const id = ++nextRoute
  split.routeId = id
  const entry = { id, split, epoch: 0 }
  routes.set(id, entry)
  split.port.onmessage = ({ data }) => {
    if (entry.epoch !== data.epoch || !routes.has(id)) return
    if (data.type === 'timing') {
      entry.late = data.late
      entry.started = true
      return
    }
    if (data.type !== 'predict' || !inference || entry.pending >= 2) return
    entry.pending++
    inference.postMessage({ ...data, id }, [data.input.buffer])
  }
  syncRoutes()
  split.level = addLevel()
  if (split.level) {
    split.connect(split.level, 0, 0)
    split.connect(split.level, 1, 1)
  } else {
    split.connect(vocal, 0)
    split.connect(backing, 1)
  }
  return split
}
function release(split) {
  if (!split) return
  removeLevel(split.level)
  routes.delete(split.routeId)
  split.port.onmessage = null
  syncRoutes()
  split?.port.postMessage('close')
  split?.disconnect()
}
function clearMeter() {
  historyFrames.length = 0
  lastSound = 0
}
function detach(tabId) {
  for (const [id, entry] of inputs) {
    if (tabId && tabId !== id) continue
    inputs.delete(id)
    entry.stream.getTracks().forEach((track) => track.stop())
    entry.node.disconnect()
    release(entry.processor)
    chrome.runtime.sendMessage({ to: 'worker', type: 'ended', tabId: id }).catch(() => {})
  }
  if (!tabId && stems) {
    stopStems()
    removeLevel(stems.level)
    release(stems.processor)
    stems = null
  }
  clearMeter()
}
async function attach(m) {
  const fresh = await navigator.mediaDevices.getUserMedia({
    audio: { mandatory: { chromeMediaSource: 'tab', chromeMediaSourceId: m.id } },
    video: false,
  })
  let processor
  try {
    await levelModule
    const err = await audioModule
    if (err) throw err
    const node = ctx.createMediaStreamSource(fresh)
    processor = splitSource()
    node.connect(inputMeter)
    node.connect(processor)
    if (stems) detach()
    clearMeter()
    inputs.set(m.tabId, { node, processor, stream: fresh, title: m.title, host: m.host })
    const end = () => {
      if (inputs.get(m.tabId)?.stream === fresh) detach(m.tabId)
    }
    fresh.getAudioTracks()[0].onended = end
    processor.onprocessorerror = end
  } catch (e) {
    release(processor)
    fresh.getTracks().forEach((track) => track.stop())
    throw e
  }
}
function localDelay() {
  if (!stems?.processor) return 0
  return (routes.get(stems.processor.routeId)?.enabled ? 92 * 1024 : 2048) / ctx.sampleRate
}
function position() {
  if (!stems) return 0
  return stems.players.length
    ? Math.min(stems.duration, stems.offset + Math.max(0, now() - stems.started - localDelay()))
    : stems.offset
}
function play(offset = 0) {
  stopStems()
  stems.offset = clamp(offset, 0, stems.duration)
  stems.started = now() + 0.03
  stems.buffers.forEach((buffer, i) => {
    const src = new AudioBufferSourceNode(ctx, { buffer })
    if (stems.processor) src.connect(stems.processor)
    else if (stems.level) src.connect(stems.level, 0, i)
    else src.connect(i ? backing : vocal)
    src.connect(inputMeter)
    src.start(stems.started, stems.offset)
    if (buffer.duration === stems.duration)
      src.onended = () => {
        if (!stems?.players.includes(src)) return
        const finish = () => {
          if (!stems?.players.includes(src)) return
          stopStems()
          stems.offset = 0
        }
        if (stems.processor) stems.tail = setTimeout(finish, 1000 * localDelay() + 50)
        else finish()
      }
    stems.players.push(src)
  })
}
async function loadStems(m) {
  const cache = await caches.open('flowtone-import')
  const files = await Promise.all(
    m.ids.map(async (id) => {
      const entry = await cache.match(id)
      if (!entry) throw Error('File transfer interrupted. Choose both files again.')
      return ctx.decodeAudioData(await entry.arrayBuffer())
    }),
  )
  const single = files.length === 1
  await levelModule
  if (single) {
    const err = await audioModule
    if (err) throw err
  }
  const processor = single ? splitSource() : null
  detach()
  stems = {
    processor,
    level: single ? null : addLevel(),
    title: m.title,
    buffers: files,
    players: [],
    offset: 0,
    duration: Math.max(...files.map((f) => f.duration)),
  }
  if (processor)
    processor.onprocessorerror = () => {
      if (stems?.processor === processor) detach()
    }
  play()
}

// Soundscapes contain filtered, independently generated stereo noise. No source samples are used.
function stopScene() {
  if (!scene) return
  const old = scene
  ramp(old.fader.gain, 0, 0.075)
  for (const n of old.sources) n.stop(now() + 0.55)
  setTimeout(() => old.fader.disconnect(), 700)
  scene = null
}
function setScene(name, profile) {
  stopScene()
  if (!name) return
  const { fader, sources } = textureGraph(ctx, profile || colors[name])
  fader.connect(texture)
  ramp(fader.gain, 1, 0.25)
  scene = { name, fader, sources, profile }
}
function sample() {
  const frames = historyFrames.filter(([v]) => v > 0.002)
  if (frames.length < 35)
    throw Error(
      'Play at least two seconds of audible audio, then try again. Protected streams may be silent.',
    )
  const mean = frames.reduce((total, [v]) => total + v, 0) / frames.length
  const spread = Math.sqrt(frames.reduce((n, [v]) => n + (v - mean) ** 2, 0) / frames.length)
  const brightness = frames.reduce((total, [, b]) => total + b, 0) / frames.length
  const profile = [
    Math.round(240 + brightness * 2250),
    clamp(0.06 + mean * 0.75, 0.06, 0.34),
    clamp(spread / mean, 0.22, 0.7),
  ]
  setScene('Custom', profile)
  return { profile }
}
function hush() {
  if (spoken) {
    spoken.onended = null
    spoken.stop()
    spoken = null
  }
  clearTimeout(duckTimeout)
  ramp(duck.gain, 1, 0.1)
}
function quiet() {
  ramp(duck.gain, 0.14)
  clearTimeout(duckTimeout)
  duckTimeout = setTimeout(hush, 30000)
}
async function say(m) {
  hush()
  if (muted || m.volume <= 0 || m.master === 0) return
  if (m.master != null) ramp(master.gain, clamp(m.master / 100, 0, 1))
  ramp(coachBus.gain, clamp(m.volume, 0, 1))
  const vol = gain(0)
  let scale
  if (m.data) {
    const bytes = Uint8Array.from(atob(m.data), (c) => c.charCodeAt(0))
    const buffer = await ctx.decodeAudioData(bytes.buffer)
    scale = cueGain(buffer, musicRms)
    if (!scale) return
    spoken = new AudioBufferSourceNode(ctx, { buffer })
  } else {
    spoken = new OscillatorNode(ctx, { frequency: 660 })
    scale = Math.min(0.068, musicRms || 0.05)
  }
  const at = now() + 0.1
  quiet()
  vol.gain.setValueAtTime(0, at)
  vol.gain.linearRampToValueAtTime(scale, at + 0.055)
  if (!m.data) vol.gain.exponentialRampToValueAtTime(0.00001, at + 0.75)
  pipe(spoken, vol, coachBus)
  spoken.onended = () => {
    spoken = null
    hush()
  }
  spoken.start(at)
  if (!m.data) spoken.stop(at + 0.8)
}
const bus = new BroadcastChannel('flowtone-levels')
const waveform = new Uint8Array(meter.fftSize),
  spectrum = new Uint8Array(meter.frequencyBinCount)
const input = new Float32Array(inputMeter.fftSize),
  bins = new Uint8Array(inputMeter.frequencyBinCount)
const historyFrames = []
let lastSeen = 0,
  lastSound = 0
bus.onmessage = () => {
  lastSeen = Date.now()
}
setInterval(() => {
  if (inputs.size || stems?.players.length) {
    inputMeter.getFloatTimeDomainData(input)
    inputMeter.getByteFrequencyData(bins)
    let power = 0,
      all = 0,
      top = 0
    for (let i = 0; i < input.length; i++) power += input[i] * input[i]
    for (let i = 0; i < bins.length; i++) {
      all += bins[i]
      if ((i * ctx.sampleRate) / inputMeter.fftSize > 2300) top += bins[i]
    }
    const rms = Math.sqrt(power / input.length)
    if (rms > 0.00015) lastSound = Date.now()
    historyFrames.push([rms, top / (all || 1)])
    if (historyFrames.length > 200) historyFrames.shift()
  }
  if (Date.now() - lastSeen > 2400) return
  meter.getByteTimeDomainData(waveform)
  meter.getByteFrequencyData(spectrum)
  bus.postMessage({ waveform, spectrum })
}, 40)
function status() {
  const sources = Array.from(inputs, ([tabId, { host, title }]) => ({ tabId, host, title }))
  const current = sources.at(-1)
  return {
    sources,
    separator: statusAI(),
    autoLevelState: settings.autoLevel === false ? 'off' : !levelReady ? 'unavailable' : 'ready',
    filling: [...levelsBySource].some((n) => n.filling),
    tabId: current?.tabId,
    host: stems ? (stems.processor ? 'Local file' : 'Local stems') : current?.host,
    title: stems?.title || current?.title,
    exact: stems?.buffers.length === 2,
    muted,
    scene: scene?.name,
    profile: scene?.profile,
    position: position(),
    duration: stems?.duration,
    playing: Boolean(stems?.players.length),
    signal: Date.now() - lastSound < 2800,
  }
}
async function command(m) {
  if (typeof m.userMuted === 'boolean' && muted !== m.userMuted) {
    muted = m.userMuted
    if (muted) {
      hush()
      master.gain.cancelScheduledValues(now())
      master.gain.setValueAtTime(0, now())
    } else ramp(master.gain, settings.master / 100)
  }
  if (m.type === 'status') return status()
  if (m.type !== 'hush' && ctx.state === 'suspended') await ctx.resume()
  if (m.s) apply(m.s, m.t)
  switch (m.type) {
    case 'attach':
      await attach(m)
      break
    case 'title': {
      const entry = inputs.get(m.tabId)
      if (entry && entry.host !== m.host) detach(m.tabId)
      else if (entry) entry.title = m.title
      break
    }
    case 'detach':
      detach(m.tabId)
      break
    case 'stems':
      await loadStems(m)
      break
    case 'transport':
      if (!stems) break
      if (stems.players.length) {
        stems.offset = position()
        stopStems()
      } else play(stems.offset)
      break
    case 'seek':
      if (!stems) break
      if (stems.players.length) play(m.offset)
      else stems.offset = m.offset
      break
    case 'mute':
      if (m.userMuted == null) muted = !muted
      apply()
      break
    case 'sample':
      return sample()
    case 'scene':
      setScene(m.name, m.profile)
      break
    case 'hush':
      hush()
      break
    case 'duck':
      quiet()
      break
    case 'ding':
    case 'say':
      await say(m)
      break
  }
  return status()
}
let queue = Promise.resolve()
chrome.runtime.onMessage.addListener((m, sender, reply) => {
  if (m.to !== 'engine' || sender.id !== chrome.runtime.id) return
  queue = queue.then(() => command(m)).then(reply, (e) => reply({ error: e.message }))
  return true
})
