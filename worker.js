import { observe, monitoring, activeClock, beatMinutes } from './presence.mjs'
import { assertCurrent, editPlan, adjustInterval } from './intervals.mjs'
import { deviceGain } from './speech-level.mjs'
import { correctDay, recordFor, archive, summarize, duration } from './history.mjs'
import { initialPrefs, autoFocus, bedValue, sessionView, timerId } from './focus.mjs'
import { presets } from './core.mjs'
import { mountMini } from './mini.mjs'
import { paths } from './icons.mjs'
import { themes } from './themes.mjs'
import { contextFor, lead, localCue, coachBody, coachLine } from './coach.mjs'
import { operatePlayer } from './media.mjs'
import { fitGoal, localSuggestion, parsePlan, plannerBody } from './planner.mjs'
import { idle, start, advance, deadline, control, ms, speechBody, speechData } from './core.mjs'

const { runtime, storage, alarms, action, tabs } = chrome
const studio = runtime.getURL('studio.html')
const url = runtime.getURL('engine.html')
const local = storage.local,
  session = storage.session
local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' })
const state = async () => {
  const { prefs, timer = idle() } = await local.get(['prefs', 'timer'])
  return { s: initialPrefs(prefs), t: timer }
}
const post = (type, data = {}) => runtime.sendMessage({ to: 'engine', type, ...data })
const exists = async () =>
  !!(await runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'], documentUrls: [url] })).length
let opening
async function ensure() {
  if (await exists()) return
  opening ??= chrome.offscreen
    .createDocument({
      url: 'engine.html',
      reasons: ['USER_MEDIA', 'AUDIO_PLAYBACK'],
      justification:
        'Route the selected tab through the mixer and play local soundscapes and study cues.',
    })
    .finally(() => {
      opening = null
    })
  await opening
}
async function engine(type, data = {}, create = true) {
  if (create) await ensure()
  else if (!(await exists())) return { muted: !!(await session.get('mixMuted')).mixMuted }
  const muted = !!(await session.get('mixMuted')).mixMuted
  const reply = await post(type, { ...data, userMuted: muted })
  if (!reply || reply.error) throw Error(reply?.error || 'Audio engine did not start. Try again.')
  return reply
}
async function show(windowId) {
  const pages = await runtime.getContexts({ contextTypes: ['TAB'] })
  const open = pages.find((p) => p.windowId === windowId && p.documentUrl?.split('#')[0] === studio)
  if (open) await tabs.update(open.tabId, { active: true })
  else await tabs.create({ windowId, url: studio })
}
async function badge(t) {
  const text = t.paused
    ? 'II'
    : { focus: 'ON', break: 'REST', done: 'END', waiting: 'AT' }[t.phase] || ''
  await action.setBadgeBackgroundColor({ color: t.phase === 'break' ? '#c2acff' : '#80f5bf' })
  await action.setBadgeText({ text })
}
const message = (kind, text) => session.set({ [kind]: text })
let chain = Promise.resolve()
function serialize(fn) {
  const result = chain.then(fn)
  chain = result.catch((e) => console.warn(e.message))
  return result
}
const fail = (err) => message('notice', err.message)
const eligible = (tab) => /^(https?:|file:|blob:https?:)/.test(tab?.url || '')
const sourceHost = (tab) => {
  const parsed = new URL(tab.url)
  return parsed.hostname || (parsed.protocol === 'file:' ? 'Local browser file' : parsed.origin)
}
const connectedIds = async () => (await session.get('sourceIds')).sourceIds || []
async function rememberSources(status) {
  const ids = status.sources?.map((x) => x.tabId) || (status.tabId ? [status.tabId] : [])
  await session.set({ sourceIds: ids })
}
async function connect(tab, explicit = false) {
  if (!explicit && !tab.audible) return
  if (!eligible(tab)) throw Error('Select a regular web page or open a local file in Sources.')
  const { s, t } = await state()
  const current = await engine('status', {}, false)
  if (current.sources?.some((x) => x.tabId === tab.id) || current.tabId === tab.id) return
  await ensure()
  const id = await chrome.tabCapture.getMediaStreamId({ targetTabId: tab.id })
  const result = await engine('attach', {
    id,
    tabId: tab.id,
    host: sourceHost(tab),
    title: tab.title,
    s,
    t,
  })
  await rememberSources(result)
  await session.set({ notice: '' })
}
async function mixHere(tab, explicit = false) {
  await transition('pulse')
  if (!eligible(tab)) return show(tab?.windowId)
  let error = ''
  try {
    if (explicit) await connect(tab, true)
  } catch (e) {
    error = e.message
  }
  try {
    const view = await miniStatus(tab)
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: mountMini,
      args: [paths, themes, view, error],
    })
  } catch {
    // Chrome internal pages and some protected viewers cannot take an overlay.
    if (error) await message('notice', error)
    await show(tab.windowId)
  }
}

chrome.commands.onCommand.addListener((cmd, tab) =>
  serialize(async () => {
    if (cmd === 'open-studio') return show(tab?.windowId)
    if (cmd === 'toggle-timer') return transition('toggle')
    if (cmd === 'mix-tab') return mixHere(tab, true)
  }),
)
tabs.onRemoved.addListener((id) =>
  serialize(async () => {
    if ((await connectedIds()).includes(id)) await disconnect(id)
  }),
)
tabs.onUpdated.addListener((id, change) => {
  if (!change.status && !change.title && !change.url) return
  serialize(async () => {
    if (!(await connectedIds()).includes(id)) return
    const tab = await tabs.get(id).catch(() => null)
    if (!eligible(tab)) return disconnect(id)
    await engine('title', { tabId: id, host: sourceHost(tab), title: tab.title }, false)
  })
})
async function disconnect(tabId) {
  const status = await engine('detach', { tabId }, false)
  await rememberSources(status)
}
async function key() {
  return (await session.get('key')).key || (await local.get('key')).key
}
const cacheName = 'flowtone-speech-v1'
async function gemini(s, text, signal) {
  const token = await key()
  if (!token) throw Error('Add a Gemini key in Voice settings.')
  const body = JSON.stringify(speechBody(s, text))
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(body)))
  const id =
    'https://flowtone.invalid/cue/' +
    Array.from(hash, (x) => x.toString(16).padStart(2, '0')).join('')
  const cache = await caches.open(cacheName)
  const hit = await cache.match(id)
  if (hit) return { data: await hit.text(), cached: true }
  const r = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
    method: 'POST',
    headers: { 'x-goog-api-key': token, 'Content-Type': 'application/json' },
    body,
    signal,
    redirect: 'error',
    credentials: 'omit',
  })
  if (!r.ok) throw Error('Gemini returned ' + r.status + '. Check your model, key and quota.')
  const data = speechData(await r.json())
  if (!data) throw Error('No voice audio returned.')
  const keys = await cache.keys()
  for (let i = 0; i <= keys.length - 24; i++) await cache.delete(keys[i])
  await cache.put(id, new Response(data))
  return { data, cached: false }
}
let speech, deviceJob, coaching
async function hush() {
  coaching?.abort()
  coaching = null
  if (deviceJob) chrome.tts.stop()
  deviceJob = null
  speech?.abort()
  speech = null
  await engine('hush', {}, false)
}
async function speak(s, text, prepared = false) {
  if (!prepared) await hush()
  if (
    !text ||
    s.voice === 'off' ||
    !s.master ||
    !s.voiceVolume ||
    (await session.get('mixMuted')).mixMuted
  )
    return
  const job = new AbortController()
  speech = job
  let note = ''
  if (s.voice === 'gemini') {
    const timeout = setTimeout(() => job.abort('timeout'), 14000)
    try {
      await message('voiceStatus', 'Preparing Gemini voice…')
      const { data, cached } = await gemini(s, text, job.signal)
      if (speech !== job) return
      const latest = (await state()).s
      if (speech !== job || latest.voice === 'off') return
      await engine('say', { data, volume: latest.voiceVolume / 100, master: latest.master })
      return message('voiceStatus', cached ? 'Gemini · cached cue' : 'Gemini · cue ready')
    } catch (e) {
      if (speech !== job) return
      note = (job.signal.aborted ? 'Gemini timed out.' : e.message) + ' '
    } finally {
      clearTimeout(timeout)
    }
  }
  if (speech !== job) return
  const voices = await chrome.tts.getVoices()
  const voice =
    voices.find((v) => !v.remote && v.lang === 'en-IN') ||
    voices.find((v) => !v.remote && v.lang?.startsWith('en'))
  if (speech !== job) return
  if (!voice) {
    const latest = (await state()).s
    if (speech !== job || latest.voice === 'off' || !latest.master || !latest.voiceVolume) return
    await engine('ding', { volume: latest.voiceVolume / 100, master: latest.master })
    return message('voiceStatus', note + 'No local English voice. Played a chime.')
  }
  if (speech !== job) return
  const current = (await state()).s
  const output = await engine('status', {}, false)
  const safe = deviceGain(current, output.muted)
  if (speech !== job || !safe || current.voice === 'off') return
  await engine('duck', {}, false)
  await message('voiceStatus', note + 'Using device speech.')
  if (speech !== job) return
  deviceJob = job
  await chrome.tts.speak(text, {
    voiceName: voice.voiceName,
    lang: voice.lang,
    rate: 0.95,
    volume: safe,
    onEvent: (e) => {
      if (speech === job && ['end', 'interrupted', 'cancelled', 'error'].includes(e.type)) {
        deviceJob = null
        engine('hush', {}, false).catch(fail)
        if (e.type === 'error') message('voiceStatus', note + 'Device speech unavailable.')
      }
    },
  })
}
async function deliverBoundary(s, t, job, index) {
  const context = contextFor(s, t)
  const fallback = localCue(s, t, context, index)
  if (!fallback || coaching !== job) return
  const audible = !!(
    s.master &&
    s.voiceVolume &&
    s.voice !== 'off' &&
    !(await session.get('mixMuted')).mixMuted
  )
  const token = s.contextCoach && audible ? await key() : null
  let text = fallback
  const prior = (await session.get('lastCue')).lastCue || ''
  if (coaching !== job) return
  let notice = ''
  if (token) {
    await message('voiceStatus', 'Preparing this reminder…')
    if (coaching !== job) return
    const intro = lead(s, t, context)
    try {
      const res = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
        method: 'POST',
        credentials: 'omit',
        redirect: 'error',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': token },
        body: JSON.stringify(coachBody(context, intro, prior)),
        signal: AbortSignal.any([job.signal, AbortSignal.timeout(8500)]),
      })
      if (!res.ok) throw Error('HTTP ' + res.status)
      text = intro + ' ' + coachLine(await res.json())
    } catch (e) {
      if (coaching !== job) return
      notice = 'Using a local cue.' + (/^HTTP [0-9]+$/.test(e.message) ? ' ' + e.message : '')
      if (/HTTP (400|401|403|429)/.test(e.message)) s = { ...s, voice: 'device' }
    }
  }
  if (coaching !== job || (deadline(t) && Date.now() >= deadline(t))) return
  await message('lastCue', text)
  if (coaching !== job) return
  if (audible) await speak(s, text, true)
  if (coaching === job && notice) await message('voiceStatus', notice)
}
async function announce(s, t) {
  await hush()
  const { counts = {} } = await local.get('counts')
  const index = counts[t.phase] || 0
  await local.set({ counts: { ...counts, [t.phase]: index + 1 } })
  const job = new AbortController()
  coaching = job
  // Launch only the current boundary. A new phase or reset aborts this job.
  deliverBoundary(s, t, job, index).catch((e) => {
    if (coaching === job) message('voiceStatus', e.message)
  })
}
const presenceAlarm = 'flowtone-presence'
async function hasWindow() {
  const list = await chrome.windows.getAll({ windowTypes: ['normal', 'popup'] })
  return list.length > 0
}
async function sync(s, t) {
  if (monitoring(t)) {
    await session.set({ clockRun: t.sessionStart })
    if (!(await alarms.get(presenceAlarm)))
      await alarms.create(presenceAlarm, { periodInMinutes: beatMinutes })
  } else {
    await session.remove('clockRun')
    await alarms.clear(presenceAlarm)
  }
  const at = deadline(t)
  if (at) await alarms.create('phase', { when: at })
  else await alarms.clear('phase')
  await badge(t)
  await engine('apply', { s, t }, false).catch(fail)
}
async function revise(m) {
  await transition('pulse')
  const { t, s } = await state(),
    now = Date.now()
  assertCurrent(t, now, m.expected)
  const edited =
    m.type === 'editPlan'
      ? editPlan(t, s, now, m.expected, m.patch)
      : { timer: adjustInterval(t, s, now, m.expected, m) }
  if (monitoring(edited.timer)) edited.timer = { ...edited.timer, seenAt: now }
  await local.set(edited)
  if (timerId(edited.timer) !== timerId(t)) await hush().catch(fail)
  await sync(edited.prefs || s, edited.timer)
}
async function transition(cmd, from, until, expected, eventTime) {
  const { s, t } = await state()
  const now = eventTime ?? Date.now()
  const pulse = cmd === 'pulse',
    closing = cmd === 'close'
  if ((pulse || closing) && !activeClock(t)) return
  if (pulse && t.awayAt != null && (!t.stop || now < t.stop)) return
  if (
    pulse &&
    t.seenAt != null &&
    now >= t.seenAt &&
    now - t.seenAt < 10000 &&
    (!deadline(t) || deadline(t) > now) &&
    (await session.get('clockRun')).clockRun === t.sessionStart
  )
    return
  const present = closing ? false : await hasWindow()
  const sameSession = !activeClock(t) || (await session.get('clockRun')).clockRun === t.sessionStart
  const safe = observe(t, s, now, { present, sameSession, closing })
  const recovered = safe !== t
  const expired = deadline(t) && deadline(t) <= now
  let next = safe
  // An outdated click, early startup alarm or delayed shortcut must never
  // become permission to start another session or to resume suspended work.
  if (!recovered) {
    if (pulse || closing || cmd === 'tick' || expired) next = advance(t, s, now)
    else if (expected && expected !== timerId(t)) return
    else if (cmd === 'schedule') {
      if (activeClock(t) || !present) return
      next = start(s, now, from, until)
    } else if (present) {
      if (cmd === 'skip' && (!activeClock(t) || t.phase === 'waiting')) return
      next = control(t, s, now, cmd)
    }
  }
  const changed = next !== t
  if (monitoring(next)) next = { ...next, seenAt: now }
  const write = changed || monitoring(next) ? { timer: next } : {}
  const previousEnded = changed && (next.phase === 'idle' || next.sessionStart !== t.sessionStart)
  const ending = next.phase === 'done' ? next : previousEnded ? t : null
  if (ending?.sessionStart != null && !['idle', 'waiting'].includes(ending.phase)) {
    const { studyLedger = {} } = await local.get('studyLedger')
    if (!studyLedger[ending.sessionStart]) {
      const updated = archive(studyLedger, recordFor(ending, s, now))
      if (updated !== studyLedger) write.studyLedger = updated
    }
  }
  if (Object.keys(write).length) await local.set(write)
  if (pulse && !changed) return
  if (
    changed &&
    (['idle', 'waiting'].includes(next.phase) ||
      (['idle', 'done'].includes(t.phase) && next.phase === 'focus'))
  )
    await session.remove('lastCue')
  if (recovered || next.paused || next.phase === 'idle' || next.phase === 'waiting')
    await hush().catch(fail)
  await sync(s, next)
  if (
    changed &&
    present &&
    !recovered &&
    !next.paused &&
    (t.phase !== next.phase || next.round !== t.round) &&
    ['focus', 'break', 'done'].includes(next.phase) &&
    !(t.paused && cmd === 'skip')
  )
    await announce(s, next)
}
alarms.onAlarm.addListener((a) => {
  if (a.name === 'phase' || a.name === presenceAlarm)
    return serialize(() => transition(a.name === 'phase' ? 'tick' : 'pulse'))
})
chrome.windows.onRemoved.addListener((id) => {
  const closedAt = Date.now()
  return serialize(async () => {
    const windows = await chrome.windows.getAll({ windowTypes: ['normal', 'popup'] })
    if (!windows.some((w) => w.id !== id)) await transition('close', '', '', undefined, closedAt)
  })
})
const restore = () =>
  serialize(async () => {
    await transition('tick')
    await caches.delete('flowtone-import')
  })
runtime.onStartup.addListener(restore)
runtime.onInstalled.addListener(restore)

// Explicit planning requests run independently of the timer and audio controls.
async function suggest(m) {
  const { minutes, countBy } = m
  const localNow = new Date()
  const clock = /^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(m.from || '')
    ? m.from
    : [localNow.getHours(), localNow.getMinutes()].map((n) => String(n).padStart(2, '0')).join(':')
  const fallback = fitGoal(
    minutes,
    countBy,
    localSuggestion(Number(clock.slice(0, 2)), minutes, m.topic),
  )
  const token = await key()
  if (!token) return { plan: fallback, provider: 'Local plan · no key saved' }
  try {
    const res = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
      method: 'POST',
      credentials: 'omit',
      redirect: 'error',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': token },
      body: JSON.stringify(plannerBody({ topic: m.topic, clock, minutes, countBy })),
      signal: AbortSignal.timeout(12500),
    })
    if (!res.ok) throw Error('HTTP ' + res.status)
    const result = parsePlan(await res.json())
    return { plan: fitGoal(minutes, countBy, result), provider: 'Gemini suggestion' }
  } catch (e) {
    const reason = /^HTTP [0-9]+$/.test(e.message) ? ' (' + e.message + ')' : ''
    return { plan: fallback, provider: 'Gemini unavailable' + reason + ' · local plan' }
  }
}
async function quickGoal(minutes, expected, run) {
  const { s, t } = await state()
  if (expected !== timerId(t) || !['idle', 'done'].includes(t.phase)) return
  const prefs = { ...s, ...autoFocus(minutes) }
  await local.set({ prefs })
  if (run) await transition('start')
  else if (t.phase === 'done') await transition('reset')
}
async function miniStatus(tab, minutes) {
  const { s, t } = await state()
  const preview = minutes != null && ['idle', 'done'].includes(t.phase)
  const view = sessionView(preview ? { ...s, ...autoFocus(minutes) } : s, preview ? idle() : t)
  const audio = await engine('status', {}, false).catch(() => ({}))
  const preset = Object.entries(presets).find(([, mix]) =>
    Object.entries(mix).every(([k, v]) => s.mix[k] === v),
  )?.[0]
  const source = audio.sources?.find((x) => x.tabId === tab.id)
  return {
    ...view,
    isBreak: t.phase === 'break',
    id: timerId(t),
    theme: s.theme || 'Tide',
    preset: preset || 'Custom',
    master: s.master,
    muted: !!audio.muted,
    local: !!audio.duration,
    connected: !!audio.tabId,
    here: !!source,
    playingFile: !!audio.playing,
    audioTitle: source?.title || audio.title || audio.scene || '',
    audioState: audio.separator,
  }
}
// The on-page view only receives presentation values. It cannot read a key,
// request speech tests, see individual study records, or pass an arbitrary tab identifier.
async function miniRequest(m, tab) {
  const { cmd } = m
  if (!['toggle', 'reset', 'skip', 'tick', 'adjust'].includes(cmd)) await transition('pulse')
  if (cmd === 'today') {
    const { s, t } = await state()
    const { studyLedger = {} } = await local.get('studyLedger')
    const { total } = summarize(studyLedger, recordFor(t, s))
    return {
      study: duration(total.focus),
      breakTime: duration(total.break),
      sessions: total.sessions,
      breaks: total.breaks,
    }
  }
  if (cmd === 'status' || cmd === 'preview')
    return miniStatus(tab, cmd === 'preview' ? m.minutes : null)
  if (cmd === 'studio') {
    if (m.minutes != null) await quickGoal(m.minutes, m.expected, false)
    await show(tab.windowId)
    return {}
  }
  if (cmd === 'adjust')
    await revise({ type: 'adjust', expected: m.expected, delta: m.delta, minutes: m.minutes })
  else if (cmd === 'start') await quickGoal(m.minutes, m.expected, true)
  else if (['toggle', 'skip', 'reset', 'tick'].includes(cmd))
    await transition(cmd, '', '', m.expected)
  else if (cmd === 'bed') await request({ type: 'prefs', patch: { bedAt: bedValue(m.value) } })
  else if (cmd === 'theme' && Object.hasOwn(themes, m.name))
    await request({ type: 'prefs', patch: { theme: m.name } })
  else if (cmd === 'mix' && Object.hasOwn(presets, m.name))
    await request({ type: 'prefs', patch: { mix: presets[m.name] } })
  else if (cmd === 'volume' && Number.isInteger(m.value) && m.value >= 0 && m.value <= 100)
    await request({ type: 'prefs', patch: { master: m.value } })
  else if (cmd === 'mute') await request({ type: 'mute' })
  else if (cmd === 'transport') await request({ type: 'transport' })
  else if (cmd === 'player') await request({ type: 'player', tabId: tab.id, action: m.action })
  else throw Error('Unknown mini player control.')
  return miniStatus(tab)
}
async function request(m) {
  if (m.type === 'suggest') return suggest(m)
  if (m.type === 'info')
    return {
      ...(await engine('status', {}, false)),
      hasKey: Boolean(await key()),
      persistent: Boolean((await local.get('key')).key),
      ...(await session.get(['notice', 'voiceStatus', 'lastCue'])),
    }
  if (m.type === 'snapshot') {
    await transition('pulse')
    const { s, t } = await state()
    return { timer: t, prefs: s }
  }
  if (m.type === 'toolbar') {
    if (m.mode === 'studio') return show(m.windowId)
    if (!['mini', 'mix'].includes(m.mode)) throw Error('Unknown toolbar action.')
    const [tab] = await tabs.query({ active: true, windowId: m.windowId })
    if (!tab || tab.id !== m.tabId) throw Error('The active tab changed. Open the menu again.')
    if (!eligible(tab)) return show(m.windowId)
    return mixHere(tab, m.mode === 'mix')
  }
  if (m.type === 'pulse') return transition('pulse')
  const { s, t } = await state()
  switch (m.type) {
    case 'prefs': {
      const prefs = { ...s, ...m.patch }
      await local.set({ prefs })
      if (
        m.patch.voice === 'off' ||
        prefs.master === 0 ||
        prefs.voiceVolume === 0 ||
        m.patch.contextCoach === false ||
        (deviceJob && (prefs.master < s.master || prefs.voiceVolume < s.voiceVolume))
      )
        await hush()
      return engine('apply', { s: prefs, t }, false)
    }
    case 'adjust':
    case 'editPlan':
      return revise(m)
    case 'quickStart':
      return quickGoal(m.minutes, m.expected, true)
    case 'time':
      return transition(m.cmd, m.from, m.until, m.expected)
    case 'correctDay': {
      const { studyLedger = {} } = await local.get('studyLedger')
      const updated = correctDay(studyLedger, m)
      await local.set({ studyLedger: updated })
      return { ok: true }
    }
    case 'clearNotice':
      return session.remove('notice')
    case 'voiceTest': {
      if (!s.master || !s.voiceVolume || (await session.get('mixMuted')).mixMuted)
        return message(
          'voiceStatus',
          'Unmute the mix and raise the master and voice levels to hear a test.',
        )
      const now = Date.now()
      const sample = { ...idle(), phase: 'break', end: now + ms(s, 'break') }
      const text = localCue(s, sample, contextFor(s, sample, now), 0)
      speak(s, text).catch((e) => message('voiceStatus', e.message))
      return
    }
    case 'persist': {
      const value = await key()
      if (!value) return
      await (m.persist ? local : session).set({ key: value })
      await (m.persist ? session : local).remove('key')
      return
    }
    case 'key':
      await hush()
      await Promise.all([session.remove('key'), local.remove('key')])
      if (m.value) await (m.persist ? local : session).set({ key: m.value })
      return message('voiceStatus', m.value ? 'Key saved. Test your voice.' : 'Key removed.')
    case 'clearCache':
      await hush()
      await caches.delete(cacheName)
      return message('voiceStatus', 'Voice cache cleared.')
    case 'detach':
      return disconnect(m.tabId)
    case 'ended':
      await rememberSources(await engine('status', {}, false))
      return
    case 'player': {
      if (!['prev', 'play', 'next'].includes(m.action)) throw Error('Unknown player action')
      const source = await engine('status', {}, false)
      if (!source.tabId) throw Error('Connect the player tab first.')
      const result = await chrome.scripting
        .executeScript({
          target: {
            tabId: source.sources?.some((x) => x.tabId === m.tabId) ? m.tabId : source.tabId,
          },
          func: operatePlayer,
          args: [m.action],
        })
        .catch(() => {
          throw Error('Return to the player and choose Mix this tab in Flowtone.')
        })
      if (!result[0]?.result)
        throw Error('This player does not expose that button. Use the source tab.')
      return { ok: true }
    }
    case 'source': {
      const current = await engine('status', {}, false)
      const tabId = m.tabId ? current.sources?.find((x) => x.tabId === m.tabId)?.tabId : current.tabId
      if (tabId) {
        const tab = await tabs.update(tabId, { active: true })
        await chrome.windows.update(tab.windowId, { focused: true })
      }
      return
    }
    case 'scene':
    case 'stems':
    case 'transport':
    case 'sample':
    case 'seek':
    case 'mute':
      if (m.type === 'mute') {
        const mixMuted = !(await session.get('mixMuted')).mixMuted
        await session.set({ mixMuted })
        if (mixMuted) await hush().catch(fail)
        return engine('mute', { s, t }, false)
      }
      return engine(m.type, { ...m, to: 'engine', s, t })
    default:
      throw Error('Unknown request')
  }
}
runtime.onMessage.addListener((m, sender, reply) => {
  if (sender.id !== runtime.id || m.to !== 'worker') return
  const overlay = sender.tab && !sender.url?.startsWith(runtime.getURL(''))
  if (overlay && (m.type !== 'mini' || sender.frameId !== 0)) return
  const task =
    m.type === 'mini' && overlay
      ? serialize(() => miniRequest(m, sender.tab))
      : ['info', 'suggest', 'player'].includes(m.type)
        ? request(m)
        : serialize(() => request(m))
  task.then(
    (data) => reply(data || {}),
    (e) => reply({ error: e.message }),
  )
  return true
})
