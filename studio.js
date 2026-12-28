import { displayTime, overdue, monitoring } from './presence.mjs'
import { goalMs } from './intervals.mjs'
import { setupSummary } from './summary-view.mjs'
import { themes, applyTheme } from './themes.mjs'
import { paths } from './icons.mjs'
import { autoFocus, initialPrefs, bedText, bedValue, sessionView, timerId } from './focus.mjs'
import { progress, durationPreset, formatMinutes } from './core.mjs'
import { fitGoal, localSuggestion, totals } from './planner.mjs'
import { renderTexture } from './textures.mjs'
import { defaults, presets, flat, idle, topic, clock, nextClock, deadline } from './core.mjs'
import { draw, cover } from './art.js'
const $ = (id) => document.getElementById(id),
  all = (q) => [...document.querySelectorAll(q)]
function icon(key) {
  const i = document.createElement('i')
  i.setAttribute('aria-hidden', 'true')
  i.innerHTML =
    '<svg viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" fill="' +
    (['play', 'pause', 'skip', 'prev', 'toggleTrack'].includes(key) ? 'currentColor' : 'none') +
    '"><path d="' +
    paths[key] +
    '"/></svg>'
  return i
}
all('[data-i]').forEach((i) => i.replaceWith(icon(i.dataset.i)))
const setIcon = (btn, k, label = '') => {
  if (btn.dataset.icon === k + label) return
  btn.dataset.icon = k + label
  btn.replaceChildren(icon(k), ...(label ? [label] : []))
}
const el = (tag, text) => {
  const out = document.createElement(tag)
  out.textContent = text
  return out
}
const active = (btn, on) => {
  btn.classList.toggle('active', !!on)
  btn.setAttribute('aria-pressed', String(!!on))
}
let toastTimer
function notify(text) {
  const toast = $('toast')
  ;(all('dialog[open]').at(-1) || document.fullscreenElement || document.body).append(toast)
  toast.textContent = text
  toast.hidden = false
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => (toast.hidden = true), 4800)
}
window.addEventListener('unhandledrejection', (e) =>
  notify(e.reason?.message || 'Could not complete action.'),
)
async function send(type, args = {}) {
  const r = await chrome.runtime.sendMessage({ to: 'worker', type, ...args })
  if (!r || r.error) throw Error(r?.error || 'Reload Flowtone to reconnect.')
  return r
}
let s = { ...defaults },
  t = idle(),
  info = {},
  latest,
  saving = {},
  saveTimer,
  solo
const summaryView = setupSummary({
  $,
  all,
  active,
  el,
  send,
  icon,
  notify,
  getLive: () => ({ s, t }),
})
const ranges = {}
function tint(node) {
  const min = +node.min || 0,
    max = +node.max || 100
  node.style.setProperty('--pct', ((+node.value - min) / (max - min)) * 100 + '%')
}
function sliders(id, cols) {
  for (const [key, label, lo = -12, hi = 12, unit = 'dB', step = 1] of cols) {
    const row = el('label', label),
      range = el('input', ''),
      value = el('output', '')
    Object.assign(range, { type: 'range', min: lo, max: hi, step, id: 'range-' + key })
    range.setAttribute('aria-label', id + ' ' + label)
    ranges[key] = (n) => {
      range.value = n
      tint(range)
      value.value = (unit === 'dB' && n > 0 ? '+' : '') + n + (unit === '%' ? '' : ' ') + unit
      range.setAttribute('aria-valuetext', value.value)
    }
    range.oninput = () => {
      solo = null
      const mix = { ...s.mix, [key]: Number(range.value) }
      ranges[key](mix[key])
      change({ mix })
      paintPresets()
    }
    range.ondblclick = () => setMix({ ...s.mix, [key]: flat[key] })
    range.onchange = commit
    row.append(range, value)
    $(id).append(row)
  }
}
sliders('vocals', [
  ['vocal', 'Level', 0, 120, '%'],
  ['body', 'Body'],
  ['clarity', 'Clarity'],
  ['air', 'Air'],
])
sliders('backing', [
  ['backing', 'Level', 0, 120, '%'],
  ['bass', 'Bass'],
  ['mids', 'Mids'],
  ['highs', 'Highs'],
  ['width', 'Width', 0, 160, '%'],
])
sliders('effects', [
  ['pulse', 'Depth', 0, 100, '%'],
  ['speed', 'Rate', 0.5, 12, 'Hz', 0.5],
  ['space', 'Space', 0, 100, '%'],
])
async function commit() {
  clearTimeout(saveTimer)
  saveTimer = 0
  const patch = saving
  if (Object.keys(patch).length === 0) return
  saving = {}
  await send('prefs', { patch })
}
function change(patch) {
  Object.assign(s, patch)
  Object.assign(saving, patch)
  if (!saveTimer)
    saveTimer = setTimeout(() => {
      saveTimer = 0
      commit()
    }, 50)
}
function setMix(mix, retain = false) {
  if (!retain) solo = null
  change({ mix: { ...mix } })
  renderPrefs()
  return commit()
}
for (const id of ['master', 'sceneVolume']) {
  $(id).oninput = () => {
    tint($(id))
    change({ [id]: +$(id).value })
  }
  $(id).onchange = commit
}
function separatorStatus() {
  const state = info.exact ? 'stems' : info.separator || 'idle'
  const label = {
    stems: 'Stems',
    loading: 'AI loading…',
    buffering: 'Buffering…',
    late: 'CPU busy',
    error: 'Fast fallback',
    active: s.separation === 'mini' ? 'Mini · 2.1s' : 'HQ · 2.1s',
    idle: s.separation === 'fast' ? 'Fast' : s.separation === 'mini' ? 'Mini' : 'Studio HQ',
    fast: 'Fast',
  }
  $('autoLevel').checked = s.autoLevel !== false
  $('fillGaps').checked = !!s.fillGaps
  const filling = !!s.fillGaps && info.filling
  $('levelHint').textContent =
    s.autoLevel === false
      ? 'Off. Volume can vary when you switch mixes.'
      : info.autoLevelState === 'unavailable'
        ? 'Output leveling unavailable. Reconnect or reload Flowtone.'
        : 'Balances the final mix. Master volume, mute and quieter breaks still apply.'
  $('modelStatus').textContent = label[state] + (filling ? ' · Auto blend' : '')
  $('modelStatus').classList.toggle('warn', ['late', 'error'].includes(state))
  $('separator').disabled = !!info.exact
  $('leakRow').hidden = s.separation === 'fast' || info.exact || state === 'error'
  $('mixHint').textContent = info.exact
    ? 'Two independent stems. Separation is bypassed.'
    : state === 'error'
      ? 'AI unavailable. Fast stereo mode is active. Switch to Fast, then back to AI to retry.'
      : state === 'late'
        ? 'This device is falling behind. Late chunks use the fast estimate. Try Mini or Fast with a single music tab.'
        : s.separation === 'fast'
          ? 'Low delay for video. Centered instruments can follow the voice.'
          : (s.separation === 'mini' ? 'Spleeter' : 'Spleeter + Open-Unmix HQ') +
            ' · 2.1 s delay. Increase leak reduction for a cleaner solo. Lower it if the sound gets thin.'
}
$('fillGaps').onchange = () => {
  change({ fillGaps: $('fillGaps').checked })
  return commit()
}
$('autoLevel').onchange = () => {
  change({ autoLevel: $('autoLevel').checked })
  separatorStatus()
  return commit()
}
$('separator').onchange = () => {
  change({ separation: $('separator').value })
  separatorStatus()
  commit()
}
$('cleanup').oninput = () => {
  const cleanup = +$('cleanup').value
  $('strength').textContent = cleanup + '%'
  tint($('cleanup'))
  change({ cleanup })
}
$('cleanup').onchange = commit
function showPane(id) {
  for (const tab of all('[data-section]')) active(tab, tab.dataset.section === id)
  for (const section of all('.audioPane')) section.hidden = section.id !== id
}
for (const tab of all('[data-section]')) tab.onclick = () => showPane(tab.dataset.section)
showPane('tune')
for (const [label, mix] of Object.entries(presets)) {
  const b = el('button', label)
  b.onclick = () => setMix(mix)
  $('presets').append(b)
}
function paintPresets() {
  for (const b of $('presets').children) {
    active(
      b,
      Object.entries(presets[b.textContent]).every(([k, v]) => s.mix[k] === v),
    )
  }
  active($('soloV'), solo?.key === 'vocal')
  active($('soloB'), solo?.key === 'backing')
}
for (const [key, id, other] of [
  ['vocal', 'soloV', 'backing'],
  ['backing', 'soloB', 'vocal'],
]) {
  $(id).onclick = () => {
    const base = solo?.base || s.mix
    if (solo?.key === key) return setMix(base)
    solo = { key, base }
    return setMix({ ...base, [key]: base[key] || 100, [other]: 0 }, true)
  }
}
$('shape').onchange = () => setMix({ ...s.mix, shape: $('shape').value })
$('restore').onclick = () => setMix(flat)
$('save').onclick = () => openDialog('saveDialog')
$('saveForm').onsubmit = async (e) => {
  e.preventDefault()
  const name = e.target.elements.label.value.trim()
  if (!name) return notify('Name your preset first.')
  const current = await send('info')
  const item = {
    name,
    separation: s.separation,
    cleanup: s.cleanup,
    mix: s.mix,
    scene: current.scene || '',
    profile: current.profile,
    volume: s.sceneVolume,
  }
  const saved = s.saved.filter((x) => x.name !== name)
  if (saved.length >= 10) return notify('Remove a preset before adding another. You can keep ten.')
  change({ saved: [...saved, item] })
  await commit()
  $('saveDialog').close()
  e.target.reset()
  notify('Mix saved')
}
let lastList = ''
function paintSaved() {
  const serialized = JSON.stringify(s.saved)
  if (lastList === serialized) return
  lastList = serialized
  $('saved').replaceChildren()
  for (const item of s.saved) {
    const wrap = el('div', ''),
      b = el('button', item.name),
      del = el('button', '')
    del.append(icon('close'))
    del.setAttribute('aria-label', 'Remove ' + item.name)
    b.onclick = async () => {
      change({
        separation: item.separation || s.separation,
        cleanup: item.cleanup ?? s.cleanup,
        sceneVolume: item.volume,
        ...(item.profile ? { profile: item.profile } : {}),
      })
      await setMix(item.mix)
      await send('scene', { name: item.scene, profile: item.profile })
      await refresh()
    }
    del.onclick = () => {
      change({ saved: s.saved.filter((x) => x.name !== item.name) })
      commit()
    }
    wrap.append(b, del)
    $('saved').append(wrap)
  }
}
for (const [name, colors] of Object.entries(themes)) {
  const b = el('button', name)
  b.dataset.theme = name
  b.style.setProperty('--swatch', colors[2])
  b.style.background =
    'radial-gradient(ellipse at 20% 100%, ' +
    colors[3] +
    '62,transparent 65%),linear-gradient(110deg, ' +
    colors[5] +
    ', ' +
    colors[4] +
    '65)'
  b.append(icon('check'))
  b.onclick = async () => {
    change({ theme: name })
    paintTheme()
    await commit()
  }
  $('swatches').append(b)
}
function paintTheme() {
  const name = s.theme || 'Tide'
  applyTheme(document.documentElement, name)
  for (const b of $('swatches').children) active(b, b.dataset.theme === name)
}
function renderPrefs() {
  paintTheme()
  for (const key in ranges) ranges[key](s.mix[key])
  for (const id of ['master', 'sceneVolume']) {
    $(id).value = s[id]
    tint($(id))
  }
  $('avatar').textContent = (s.name.trim()[0] || 'F').toUpperCase()
  $('waveChoice').value = s.wave
  $('shape').value = s.mix.shape || 'sine'
  $('separator').value = s.separation
  $('cleanup').value = s.cleanup
  tint($('cleanup'))
  $('strength').textContent = s.cleanup + '%'
  separatorStatus()
  paintSaved()
  paintPresets()
  paintTimer()
}
let lastTick = 0
const isActive = () => !['idle', 'done'].includes(t.phase)
let paintedLog
const shortElapsed = (n) =>
  n > 0 && n < 60000 ? Math.floor(n / 1000) + 's' : formatMinutes(Math.floor(n / 60000))
function paintProgress(now) {
  const hidden = ['idle', 'waiting'].includes(t.phase)
  $('progressLine').hidden = $('sessionLog').hidden = hidden
  if (hidden) return
  const stats = progress(t, s, now)
  const line =
    'Focus ' +
    shortElapsed(stats.focus) +
    ' / ' +
    formatMinutes(Math.ceil(goalMs(s, t) / 60000)) +
    ' · Break ' +
    shortElapsed(stats.break)
  $('progressLine').textContent =
    line + (stats.paused ? ' · Paused ' + shortElapsed(stats.paused) : '')
  $('liveStats').textContent =
    stats.roundsDone +
    ' complete rounds · ' +
    stats.skips +
    ' skipped intervals · ' +
    stats.pauses +
    ' pauses'
  if (paintedLog === t.log) return
  paintedLog = t.log
  $('logRows').replaceChildren()
  for (const row of t.log || []) {
    const item = el('div', '')
    const name = row.long ? 'Long break' : row.phase === 'break' ? 'Break' : 'Focus'
    const detail = row.reason === 'skip' ? ' · skipped' : row.reason === 'cutoff' ? ' · cutoff' : ''
    const paused = row.pausedMs ? ' · paused ' + clock(row.pausedMs) : ''
    item.append(el('span', name + ' ' + row.round + detail), el('span', clock(row.used) + paused))
    $('logRows').append(item)
  }
}
let editing = false,
  sending = false
const goalInput = $('focusGoal')
const goalOK = () =>
  Number.isInteger(+goalInput.value) && +goalInput.value >= 1 && +goalInput.value <= 720
const viewPrefs = () =>
  editing && goalOK() && !isActive() ? { ...s, ...autoFocus(+goalInput.value) } : s
const hm = (stamp) =>
  [new Date(stamp).getHours(), new Date(stamp).getMinutes()]
    .map((n) => String(n).padStart(2, '0'))
    .join(':')
function paintTimer() {
  const now = Date.now()
  if (isActive()) editing = false
  const settings = viewPrefs()
  const view = sessionView(settings, editing ? idle() : t, now)
  const remaining = view.end ? view.end - displayTime(t, now) : view.left
  const shortTime = (stamp) =>
    new Date(stamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  $('time').textContent = shortTime(now)
  $('today').textContent = new Date(now).toLocaleDateString([], {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  })
  $('untilBed').textContent = bedText(s.bedAt, now)
  $('bedtime').classList.toggle('chosen', !!s.bedAt)
  $('bedtime').classList.toggle('due', Boolean(s.bedAt && s.bedAt <= now))
  $('bedtime').title = s.bedAt ? 'Bedtime · ' + shortTime(s.bedAt) + ' · Edit' : 'Set bedtime'
  $('bedtime').setAttribute('aria-label', $('untilBed').textContent + ' · Edit bedtime')
  $('session').querySelector('span').textContent = view.active
    ? 'Session ' + t.round + ' / ' + s.rounds
    : 'Session'
  $('phase').textContent = view.phase
  $('round').textContent = view.round + ' of ' + view.rounds
  $('round').hidden = $('round').previousElementSibling.hidden = view.rounds === 1
  $('count').textContent = clock(remaining)
  $('count').classList.toggle('longTime', remaining > 5999000)
  $('stage').classList.toggle('resting', t.phase === 'break')
  $('durationBar').hidden = view.active
  $('liveTiming').hidden = !view.active || view.waiting
  $('cutMinute').disabled = sending || remaining <= 60000
  $('addMinute').disabled =
    sending ||
    remaining + 60000 > (t.phase === 'break' ? 90 : 720) * 60000 ||
    !!(t.stop && now + remaining + 60000 > t.stop)
  $('editRemaining').disabled = sending
  summaryView.refresh(now)
  if (!editing && document.activeElement !== goalInput) goalInput.value = String(view.focus)
  $('less').disabled = +goalInput.value <= 1
  $('more').disabled = +goalInput.value >= 720
  $('topicLink').hidden = !view.waiting && !s.topics.trim()
  $('subject').textContent = view.waiting
    ? 'Scheduled for ' + shortTime(t.end)
    : topic(settings, view.round)
  $('upcoming').textContent = editing && !goalOK() ? 'Enter 1–720 whole minutes.' : view.note
  $('upcoming').classList.toggle('late', !view.active && !view.done && view.bedWarning)
  paintProgress(displayTime(t, now))
  $('progressLine').hidden ||= editing
  $('dots').hidden = !view.active || view.rounds <= 1
  const key = [view.round, view.rounds, t.phase].join('-')
  if ($('dots').dataset.key !== key) {
    $('dots').dataset.key = key
    $('dots').replaceChildren()
    for (let i = 0; i < view.rounds; i++) {
      const dot = el('span', '')
      if (i < view.round) dot.className = 'on'
      $('dots').append(dot)
    }
  }
  setIcon($('toggle'), view.playing ? 'pause' : 'play', view.action)
  $('toggle').disabled = sending || (editing && !goalOK())
  $('skip').hidden = !view.active || view.waiting
  $('reset').hidden = t.phase === 'idle' || editing
  $('reset').disabled = sending || $('reset').hidden
  $('skip').disabled = sending || $('skip').hidden
  document.title = (view.active ? clock(remaining) + ' · ' : '') + 'Flowtone'
  if ((overdue(t, now) || (deadline(t) && deadline(t) <= now)) && Math.abs(now - lastTick) > 1200) {
    lastTick = now
    send('time', { cmd: 'tick' })
  }
}
goalInput.oninput = () => {
  editing = true
  paintTimer()
}
goalInput.onfocus = () => goalInput.select()
goalInput.onkeydown = (e) => {
  if (e.key === 'Enter') {
    e.preventDefault()
    $('toggle').click()
  }
  if (e.key === 'Escape') {
    editing = false
    goalInput.blur()
    paintTimer()
  }
}
for (const [id, n] of [
  ['less', -5],
  ['more', 5],
])
  $(id).onclick = () => {
    goalInput.value = Math.min(720, Math.max(1, (+goalInput.value || 0) + n))
    goalInput.oninput()
  }
async function timeAction(cmd) {
  if (sending) return
  if (cmd === 'toggle' && !isActive() && editing && !goalOK()) return goalInput.reportValidity()
  sending = true
  const expected = timerId(t)
  paintTimer()
  try {
    await commit()
    if (cmd === 'toggle' && editing && !isActive()) {
      await send('quickStart', { minutes: +goalInput.value, expected })
      editing = false
    } else await send('time', { cmd, expected })
  } finally {
    sending = false
    paintTimer()
  }
}
for (const cmd of ['toggle', 'skip', 'reset']) $(cmd).onclick = () => timeAction(cmd)
let intervalKey, planKey
async function adjustTime(data, expected = timerId(t)) {
  if (sending) return
  sending = true
  paintTimer()
  try {
    await send('adjust', { expected, ...data })
    if ($('remaining').open) $('remaining').close()
  } finally {
    sending = false
    paintTimer()
  }
}
$('addMinute').onclick = () => adjustTime({ delta: 1 })
$('cutMinute').onclick = () => adjustTime({ delta: -1 })
$('remainForm').onsubmit = (e) => {
  e.preventDefault()
  return adjustTime({ minutes: +$('remainingInput').value }, intervalKey)
}
const stage = $('stage')
for (const dlg of all('dialog')) stage.append(dlg)
function fullIcon() {
  const full = document.fullscreenElement === stage
  const btn = $('expand')
  btn.title = full ? 'Exit full screen' : 'Full screen'
  btn.setAttribute('aria-label', btn.title)
  setIcon(btn, full ? 'shrink' : 'expand')
}
document.addEventListener('fullscreenchange', fullIcon)
$('expand').onclick = async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen()
    else await stage.requestFullscreen()
  } catch {
    notify('Fullscreen unavailable. Open Flowtone in a regular tab.')
  }
  fullIcon()
}
function previewBed() {
  const value = $('bedInput').value
  if (!value) {
    $('bedPreview').textContent = 'Select a time on your local clock.'
    return
  }
  const now = Date.now(),
    at = bedValue(value, now)
  const day = new Date(at).toDateString() === new Date(now).toDateString() ? 'Today' : 'Tomorrow'
  $('bedPreview').textContent =
    day + ' · ' + bedText(at, now) + '. This countdown runs separately from focus.'
}
$('bedInput').oninput = previewBed
async function saveBed(value) {
  const bedAt = bedValue(value)
  change({ bedAt })
  await commit()
  paintTimer()
  $('bed').close()
}
$('bedForm').onsubmit = (e) => {
  e.preventDefault()
  return saveBed($('bedInput').value)
}
$('removeBed').onclick = () => saveBed('')
$('waveChoice').onchange = () => {
  change({ wave: $('waveChoice').value })
  commit()
}
const plan = $('planForm'),
  voice = $('voiceForm')
function assign(form, keys) {
  for (const key of keys) form.elements.namedItem(key).value = String(s[key])
}
const intervalKeys = ['work', 'rest', 'rounds', 'longRest', 'every']
const studyKeys = [...intervalKeys, 'breakMode', 'topics']
let draft = {},
  revision = 0
const voiceKeys = ['name', 'voice', 'speaker', 'model', 'language', 'style', 'voiceVolume']
async function openDialog(id) {
  if ($(id).open) return
  if (id === 'bed') {
    $('bedInput').value = s.bedAt ? hm(s.bedAt) : '23:00'
    $('removeBed').hidden = !s.bedAt
    previewBed()
  }
  if (id === 'remaining') {
    intervalKey = timerId(t)
    const input = $('remainingInput')
    input.max = t.phase === 'break' ? 90 : 720
    input.value = Math.max(
      1,
      Math.ceil((t.paused ? t.left : Math.min(t.end, t.stop || Infinity) - Date.now()) / 60000),
    )
    $('remainingTitle').textContent = t.phase === 'break' ? 'Break time left' : 'Focus time left'
  }
  if (id === 'plan') {
    planKey = timerId(t)
    plan.reset()
    revision++
    $('provider').textContent = ''
    $('sessionLog').open = $('schedule').open = false
    $('customPlan').open = true
    paintProgress(Date.now())
    assign(plan, studyKeys)
    setDraft(viewPrefs())
    $('planOptions').hidden = isActive()
    plan.elements.namedItem('rounds').min = isActive() ? t.round + Number(t.phase === 'break') : 1
    $('planPrivacy').textContent = info.hasKey
      ? 'Gemini gets your topic, goal and local start time on request. API fees may apply.'
      : 'Local suggestion. Add a Gemini key via your profile for AI.'
    $('goal').disabled = isActive()
    plan.elements.from.disabled = plan.elements.until.disabled = isActive()
    $('quick').hidden = isActive()
    $('planNote').textContent = isActive()
      ? 'Changes apply to the current and upcoming intervals. Completed time stays in your summary.'
      : ''
    preview()
  }
  if (id === 'mixer') showPane('tune')
  if (id === 'voice') {
    assign(voice, voiceKeys)
    $('api').value = ''
    $('contextCoach').checked = s.contextCoach
    $('keySettings').open = s.voice === 'gemini' && !info.hasKey
    $('remember').checked = !!info.persistent
    cloud()
  }
  if (id === 'custom') {
    $('download').disabled = $('replay').disabled = !s.profile
    $('profile').textContent = s.profile
      ? 'Saved texture · ' + s.profile[0] + ' Hz filter · ' + s.profile[1].toFixed(2) + ' Hz swell'
      : 'No saved texture yet.'
  }
  $(id).showModal()
  if (id === 'remaining') $('remainingInput').select()
}
all('[data-open]').forEach((b) => (b.onclick = () => openDialog(b.dataset.open)))
all('[data-close]').forEach((b) => (b.onclick = () => b.closest('dialog').close()))
function setDraft(p) {
  draft = Object.fromEntries(
    [...intervalKeys, 'block', 'countBy', 'lastWork'].map((k) => [k, p[k] ?? defaults[k]]),
  )
  for (const k of intervalKeys) plan.elements.namedItem(k).value = String(draft[k])
  $('countBy').value = draft.countBy
  $('goal').value = draft.block || totals(draft).total
  $('goal').required = false
  $('goal').min = draft.block ? Math.min(15, draft.block) : 1
  $('goal').max = draft.block ? 720 : 13000
}
function preview() {
  const { from, until } = plan.elements
  const at = nextClock(from.value, Date.now()),
    stop = nextClock(until.value, at || Date.now())
  const fmt = (stamp) =>
    new Date(stamp).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' })
  const { events, summary, total } = totals(draft)
  const finish = (at || Date.now()) + total * 60000
  $('planTotals').textContent = (isActive() ? 'Interval template · ' : '') + summary
  $('bands').replaceChildren()
  for (const e of events) {
    const span = el('span', '')
    span.style.flexGrow = String(e.minutes)
    span.className = e.label.split(' ')[0]
    span.title = e.label + ' · ' + e.minutes + ' min'
    $('bands').append(span)
  }
  const short = events.filter((e) => e.label === 'Short break').length
  const long = events.filter((e) => e.label === 'Long break').length
  $('cycle').textContent = [
    draft.rounds + ' × ' + draft.work + ' min',
    short ? short + ' × ' + draft.rest + ' min short' : '',
    long ? long + ' × ' + draft.longRest + ' min long' : '',
  ]
    .filter(Boolean)
    .join(' · ')
  if (draft.lastWork)
    $('cycle').textContent = $('cycle').textContent.replace(
      draft.rounds + ' × ' + draft.work + ' min',
      draft.rounds - 1 + ' × ' + draft.work + ' + ' + draft.lastWork + ' min',
    )
  $('bands').setAttribute(
    'aria-label',
    events.map((e) => e.label + ' ' + e.minutes + ' min').join(', '),
  )
  $('legend').textContent =
    draft.rounds === 1
      ? 'Uninterrupted focus'
      : !long
        ? 'Short breaks between rounds'
        : 'A long break follows every ' + (draft.every - 1) + ' short breaks.'
  $('previewClock').textContent =
    at || stop
      ? (at ? fmt(at) : 'Now') +
        ' → ' +
        fmt(stop ? Math.min(finish, stop) : finish) +
        (stop && stop < finish ? ' · cutoff shortens this plan' : '')
      : ''
  $('applyPlan').disabled = $('recommend').dataset.wait === 'yes'
  setIcon(
    $('applyPlan'),
    at ? 'clock' : stop ? 'play' : 'check',
    at ? 'Schedule session' : stop ? 'Save & start' : 'Save session',
  )
  $('recommend').disabled = draft.countBy === 'continuous' || $('recommend').dataset.wait === 'yes'
  for (const btn of all('[data-set]'))
    active(btn, !draft.block && btn.dataset.set === draft.work + ',' + draft.rest)
  for (const btn of all('[data-block]')) active(btn, draft.block === Number(btn.dataset.block))
}
function newDraft() {
  revision++
  $('provider').textContent = ''
}
function byGoal() {
  const minutes = +$('goal').value,
    mode = $('countBy').value
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 720) return
  if (minutes < 15) setDraft({ ...autoFocus(minutes), countBy: mode })
  else if ([180, 360].includes(minutes)) setDraft(durationPreset(minutes, mode))
  else if (mode === 'continuous')
    setDraft({ ...defaults, work: minutes, rounds: 1, block: minutes, countBy: mode })
  else
    setDraft(
      fitGoal(
        minutes,
        mode,
        localSuggestion(new Date().getHours(), minutes, plan.elements.topics.value),
      ),
    )
}
plan.oninput = (e) => {
  const el = e.target
  newDraft()
  if (intervalKeys.includes(el.name)) {
    draft = {
      ...draft,
      ...fields(plan, intervalKeys),
      every: +plan.elements.namedItem('every').value,
      block: 0,
      countBy: 'total',
      lastWork: ['work', 'rounds'].includes(el.name) ? 0 : draft.lastWork,
    }
    $('countBy').value = 'total'
    $('goal').min = 1
    $('goal').max = 13000
    $('goal').value = totals(draft).total
  } else if (el.id === 'goal' || el.id === 'countBy') {
    $('goal').min = 1
    $('goal').max = 720
    $('goal').required = true
    byGoal()
  }
  preview()
}
for (const b of all('[data-set]'))
  b.onclick = () => {
    newDraft()
    const [work, rest] = b.dataset.set.split(',').map(Number)
    setDraft({ ...defaults, work, rest, longRest: Math.max(15, rest * 2), rounds: 4 })
    preview()
  }
for (const b of all('[data-block]'))
  b.onclick = () => {
    newDraft()
    setDraft(durationPreset(Number(b.dataset.block), $('countBy').value))
    preview()
  }
$('recommend').onclick = async () => {
  const minutes = +$('goal').value,
    countBy = $('countBy').value
  if (!Number.isInteger(minutes) || minutes < 15 || minutes > 720)
    return notify('Choose a goal from 15 to 720 minutes.')
  const ref = ++revision
  const b = $('recommend')
  b.dataset.wait = 'yes'
  $('applyPlan').disabled = true
  b.disabled = true
  $('provider').textContent = info.hasKey ? 'Asking Gemini…' : 'Planning breaks…'
  try {
    const result = await send('suggest', {
      topic: plan.elements.topics.value.trim(),
      minutes,
      countBy,
      from: plan.elements.from.value,
    })
    if (revision !== ref || !$('plan').open) return
    setDraft(result.plan)
    $('provider').textContent = result.provider + ' · review before saving'
  } finally {
    delete b.dataset.wait
    preview()
  }
}
const fields = (form, keys) =>
  Object.fromEntries(
    keys.map((k) => {
      const el = form.elements.namedItem(k)
      return [k, ['number', 'range'].includes(el.type) ? Number(el.value) : el.value.trim()]
    }),
  )
plan.onsubmit = async (e) => {
  e.preventDefault()
  if (draft.rounds > draft.every && draft.every && draft.longRest <= draft.rest) {
    $('customPlan').open = true
    return notify('Make the long break longer than the short break.')
  }
  revision++
  if ($('recommend').dataset.wait === 'yes') return
  if (planKey !== timerId(t)) return notify('The timer changed. Reopen your plan to edit it.')
  const patch = { ...draft, ...fields(plan, ['topics', 'breakMode']) }
  editing = false
  if (isActive()) {
    await commit()
    await send('editPlan', { expected: planKey, patch })
    $('plan').close()
    return
  }
  change(patch)
  await commit()
  const from = plan.elements.from.value,
    until = plan.elements.until.value
  if (!isActive() && (from || until)) await send('time', { cmd: 'schedule', from, until })
  else if (t.phase === 'done') await send('time', { cmd: 'reset' })
  $('plan').close()
}
function cloud() {
  $('cloud').hidden = voice.elements.voice.value !== 'gemini'
  $('test').disabled = voice.elements.voice.value === 'off'
  tint(voice.elements.voiceVolume)
}
voice.oninput = (event) => {
  cloud()
  if (event?.target?.name === 'voice' && voice.elements.voice.value === 'gemini' && !info.hasKey)
    $('keySettings').open = true
}
async function saveVoice() {
  const patch = { ...fields(voice, voiceKeys), contextCoach: $('contextCoach').checked }
  if ($('api').value.trim()) {
    await send('key', { value: $('api').value.trim(), persist: $('remember').checked })
    $('api').value = ''
  } else if (info.hasKey && $('remember').checked !== info.persistent) {
    await send('persist', { persist: $('remember').checked })
  }
  change(patch)
  await commit()
  await refresh()
}
voice.onsubmit = async (e) => {
  e.preventDefault()
  await saveVoice()
  $('voice').close()
}
$('test').onclick = async () => {
  await saveVoice()
  await send('voiceTest')
}
$('forget').onclick = async () => {
  await send('key', { value: '' })
  $('api').value = ''
  $('remember').checked = false
  await refresh()
}
$('clear').onclick = async () => {
  await send('clearCache')
  await refresh()
}
$('fileForm').onsubmit = $('stemForm').onsubmit = async (e) => {
  e.preventDefault()
  const f = e.target,
    files = (f.id === 'fileForm' ? ['single'] : ['v', 'b']).map((k) => f.elements[k].files[0])
  if (files.some((file) => file.size > 90 * 1024 * 1024))
    return notify('Use files smaller than 90 MB each.')
  const b = f.querySelector('button')
  b.disabled = true
  b.textContent = 'Decoding…'
  const ids = files.map(() => 'https://flowtone.invalid/' + crypto.randomUUID())
  try {
    const cache = await caches.open('flowtone-import')
    await Promise.all(files.map((file, i) => cache.put(ids[i], new Response(file))))
    await send('stems', { title: files.map((x) => x.name).join(' + '), ids })
    f.reset()
    $('sources').close()
    await refresh()
  } finally {
    const cache = await caches.open('flowtone-import')
    await Promise.all(ids.map((id) => cache.delete(id)))
    b.disabled = false
    b.textContent = 'Load & play'
  }
}
for (const button of all('[data-track]'))
  button.onclick = async () => {
    button.disabled = true
    try {
      await send('player', { action: button.dataset.track })
    } catch (e) {
      notify(e.message)
    } finally {
      button.disabled = false
    }
  }
$('return').onclick = () => (info.tabId ? send('source') : openDialog('sources'))
$('detach').onclick = async () => {
  await send('detach')
  await refresh()
}
$('mute').onclick = async () => {
  await send('mute')
  await refresh()
}
$('pauseMusic').onclick = async () => {
  await send('transport')
  await refresh()
}
$('position').oninput = () => tint($('position'))
$('position').onchange = () => send('seek', { offset: +$('position').value })
all('[data-scene]').forEach((b, i) => {
  cover(b.querySelector('canvas'), i)
  b.onclick = async () => {
    const name = b.dataset.scene
    if (name === 'Custom' && info.scene !== name) return openDialog('custom')
    await send('scene', { name: info.scene === name ? '' : name })
    await refresh()
  }
})
for (const id of ['sample', 'replay'])
  $(id).onclick = async () => {
    if (id === 'sample') {
      const { profile } = await send('sample')
      change({ profile })
      await commit()
    } else await send('scene', { name: 'Custom', profile: s.profile })
    if ($('base').value !== 'current') await setMix(presets[$('base').value])
    $('custom').close()
    await refresh()
  }
let previousSources = ''
function paintSources(sources = []) {
  const key = JSON.stringify(sources)
  if (previousSources === key) return
  previousSources = key
  const list = $('sourceList')
  list.replaceChildren()
  if (sources.length) list.append(el('h3', 'Connected tabs · ' + sources.length))
  for (const source of sources) {
    const row = el('div', ''),
      button = el('button', source.title || source.host)
    button.title = 'Return to ' + source.host
    button.onclick = () => send('source', { tabId: source.tabId })
    const stop = el('button', 'Disconnect')
    stop.className = 'small'
    stop.onclick = async () => {
      await send('detach', { tabId: source.tabId })
      await refresh()
    }
    row.append(button, stop)
    list.append(row)
  }
}
let busy = false
async function refresh() {
  if (busy) return
  busy = true
  try {
    info = await send('info')
    const linked = info.tabId || info.duration
    paintSources(info.sources)
    const multi = info.sources?.length > 1
    $('title').textContent = multi
      ? info.sources.length + ' tabs · shared mix'
      : info.title || 'Connect your music'
    $('detach').title = multi ? 'Disconnect all sources' : 'Disconnect source'
    $('detach').textContent = $('detach').title
    $('songControls').hidden = !info.tabId
    $('songControls').setAttribute('aria-label', 'Control ' + (info.title || 'connected player'))
    $('detach').setAttribute('aria-label', $('detach').title)
    $('host').textContent = linked
      ? (multi ? info.sources.map((x) => x.host).join(' · ') : info.host) +
        (info.tabId && !info.signal ? ' · No signal. Check playback or disconnect.' : '')
      : 'Choose a source or connect a playing tab'
    $('return').title = info.tabId ? 'Return to music tab' : 'Source options'
    $('return').setAttribute('aria-label', $('return').title)
    $('sourcesButton').hidden = !linked
    separatorStatus()
    if (linked) {
      const mode = $('presets').querySelector('.active')?.textContent || 'Custom'
      $('host').textContent =
        mode + ' · ' + $('modelStatus').textContent + ' · ' + $('host').textContent
    }
    $('host').title = $('host').textContent
    $('title').title = info.title || ''
    $('audioLabel').title = info.scene
      ? 'Soundscape playing · ' + info.scene
      : 'Mixer, soundscapes and effects'
    $('audioLabel').classList.toggle('playing', !!info.scene)
    $('detach').hidden = !linked
    $('local').hidden = !info.duration
    if (info.duration && !$('position').matches(':active')) {
      $('position').max = info.duration
      $('position').value = info.position
      tint($('position'))
      setIcon($('pauseMusic'), info.playing ? 'pause' : 'play')
    }
    setIcon($('mute'), info.muted ? 'muted' : 'volume')
    $('api').placeholder = info.hasKey ? 'Key saved · enter to replace' : 'Enter your key'
    $('forget').disabled = !info.hasKey
    $('voiceNote').textContent =
      info.voiceStatus || 'With no key, reminders use local wording and device speech.'
    $('status').textContent = t.timedOut
      ? 'Cutoff reached · reset to unmute'
      : info.muted
        ? 'Mix muted'
        : s.voice === 'off'
          ? 'Coach off'
          : /error|fail|unavailable|HTTP|timed out/i.test(info.voiceStatus || '')
            ? info.voiceStatus
            : ''
    $('cue').textContent = s.voice === 'off' ? '' : info.lastCue || ''
    $('cue').title = $('cue').textContent
    $('sceneNote').textContent = info.scene
      ? info.scene + ' is playing · select it again to stop.'
      : 'Play a texture on its own or layer it over your music.'
    for (const b of all('[data-scene]')) {
      const on = b.dataset.scene === info.scene
      active(b, on)
      const key = on ? 'pause' : b.dataset.scene === 'Custom' ? 'spark' : 'play'
      if (b.dataset.symbol !== key) {
        b.querySelector('i').replaceWith(icon(key))
        b.dataset.symbol = key
      }
    }
    if (info.notice) {
      notify(info.notice)
      await send('clearNotice')
    }
  } finally {
    busy = false
  }
}
$('download').onclick = async () => {
  const btn = $('download')
  btn.disabled = true
  btn.textContent = 'Rendering…'
  try {
    const file = await renderTexture(s.profile, s.mix)
    const a = el('a', '')
    a.href = URL.createObjectURL(file)
    a.download = 'Flowtone-Ambience.wav'
    document.body.append(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(a.href), 60000)
  } finally {
    btn.disabled = false
    btn.textContent = 'Export 1 min WAV'
  }
}
const keyList = [
  ['Mini · connect tab', 'Alt Shift U'],
  ['Open studio', 'Alt Shift S'],
  ['Toggle timer anywhere', 'Alt Shift P'],
  ['Start / pause / resume', 'Space'],
  ['Skip interval', 'N'],
  ['Reset session', 'Shift R'],
  ['Full screen', 'F'],
  ['Bedtime', 'B'],
  ['Mute mix', 'M'],
  ['Play / pause song', 'K'],
  ['Previous / next song', 'Shift ← / →'],
  ['Edit session intervals', 'S'],
  ['Time left · this interval', 'E'],
  ['Add or remove one minute', '+ / −'],
  ['Study summary', 'H'],
  ['Audio mixer', 'A'],
  ['Theme', 'T'],
  ['Voice', 'V'],
  ['Shortcuts', '?'],
  ['Close dialog / exit full screen', 'Esc'],
]
for (const [label, keys] of keyList) {
  const row = el('div', '')
  row.append(el('span', label), el('kbd', keys))
  $('keyList').append(row)
}
window.addEventListener('keydown', (e) => {
  if (
    e.ctrlKey ||
    e.metaKey ||
    e.altKey ||
    e.repeat ||
    e.isComposing ||
    document.querySelector('dialog[open]') ||
    e.target.closest?.('input,select,textarea,[contenteditable="true"]')
  )
    return
  const key = e.key.toLowerCase()
  if (key === 'escape' && !$('history').hidden) {
    $('closeHistory').click()
    return
  }
  if (['+', '=', '-'].includes(key) && !$('liveTiming').hidden) {
    e.preventDefault()
    $(key === '-' ? 'cutMinute' : 'addMinute').click()
    return
  }
  const song = (action) =>
    info.tabId
      ? document.querySelector('[data-track="' + action + '"]')
      : action === 'play' && info.duration
        ? $('pauseMusic')
        : null
  const action =
    key === 'k'
      ? song('play')
      : e.shiftKey && key === 'arrowleft'
        ? song('prev')
        : e.shiftKey && key === 'arrowright'
          ? song('next')
          : null
  const id =
    key === '?'
      ? 'shortcuts'
      : e.shiftKey
        ? key === 'r'
          ? 'reset'
          : null
        : {
            f: 'expand',
            m: 'mute',
            n: 'skip',
            b: 'bedtime',
            s: 'session',
            h: 'historyBtn',
            e: $('liveTiming').hidden ? null : 'editRemaining',
            v: 'avatar',
            a: 'audioLabel',
            t: 'palette',
            ' ': 'toggle',
          }[key]
  const target = action || (id && $(id))
  if (!target || target.hidden || target.disabled) return
  if (key === ' ' && e.target.closest?.('button:focus-visible,a:focus-visible,summary')) return
  e.preventDefault()
  target.click()
})
const levels = new BroadcastChannel('flowtone-levels')
let lastReceived = 0
levels.onmessage = (e) => {
  latest = e.data
  lastReceived = performance.now()
}
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
let lastPaint = -2000
function animate(time) {
  const still = reduced.matches || s.wave === 'Still'
  if (time - lastPaint > (still ? 1000 : 41)) {
    lastPaint = time
    draw(
      $('wave'),
      s.wave,
      still ? 0 : time * 0.00038,
      !still && time - lastReceived < 500 ? latest : null,
      t.phase === 'break',
      s.theme,
    )
  }
  requestAnimationFrame(animate)
}
async function init() {
  const data = await send('snapshot')
  s = initialPrefs(data.prefs)
  t = data.timer || idle()
  renderPrefs()
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'session') {
      refresh()
      return
    }
    if (area !== 'local') return
    if (changes.studyLedger) summaryView.update(changes.studyLedger.newValue || {})
    if (changes.timer) {
      t = changes.timer.newValue || idle()
      paintTimer()
    }
    if (changes.prefs) {
      s = { ...defaults, ...changes.prefs.newValue, ...saving }
      renderPrefs()
    }
  })
  setInterval(paintTimer, 500)
  setInterval(() => {
    if (!document.hidden && monitoring(t)) send('pulse')
  }, 12000)
  const poll = () => {
    if (!document.hidden) {
      levels.postMessage('listen')
      refresh()
    }
  }
  setInterval(poll, 1000)
  document.addEventListener('visibilitychange', poll)
  window.addEventListener('pagehide', () => {
    commit()
    $('api').value = ''
  })
  poll()
  requestAnimationFrame(animate)
}
init()
