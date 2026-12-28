// Chrome serializes this function into the selected tab's isolated world.
// Keep its dependencies explicit. No user data, HTML or scripts come from the host page.
export function mountMini(paths, themes, initial, initialError = '') {
  const runtime = chrome.runtime
  if (globalThis.__flowtoneMini?.alive()) {
    globalThis.__flowtoneMini.reopen(initial)
    return true
  }
  const host = document.createElement('div')
  host.setAttribute('data-flowtone-mini', '')
  host.style.cssText =
    'all:initial!important;position:fixed!important;display:block!important;bottom:18px!important;right:18px!important;z-index:2147483647!important;color-scheme:dark!important;direction:ltr!important'
  const root = host.attachShadow({ mode: 'closed' })
  const el = (tag, parent, cls = '', text = '') => {
    const x = document.createElement(tag)
    if (cls) x.className = cls
    if (text) x.textContent = text
    parent.append(x)
    return x
  }
  const styles = el('style', root)
  styles.textContent = `
 :host {--accent:#8bf4c5;--bg:#101418;--panel:#162129;--edge:#42dabb;--other:#8e79f7;--wash:#13343a}
 *{box-sizing:border-box;line-height:1.3;font-family:system-ui,sans-serif}
 [hidden]{display:none!important}
 .panel{position:relative;width:min(322px,calc(100vw - 24px));max-height:calc(100dvh - 28px);overflow:auto;
 font-size:13px;color:#f4f7fb; background:radial-gradient(ellipse at -8% 45%,color-mix(in srgb,var(--edge) 19%,transparent),transparent 65%),radial-gradient(ellipse at 105% 31%,color-mix(in srgb,var(--other) 16%,transparent),transparent 60%),var(--panel);
 border:1px solid #ffffff29;border-radius:22px;padding:12px;
 box-shadow:0 14px 60px #0006,0 2px 9px #0003;color-scheme:dark}
 button,input,select{border:none;background:transparent;color:inherit;outline-offset:2px;padding:0;font-size:inherit}
 button,.r,label,.goal,.tools,.top,.foot,.dock{display:flex;align-items:center;justify-content:center}
 button{height:30px;border-radius:99px;padding:0 7px;gap:6px;cursor:pointer;flex:none;font-weight:600}
 button:hover{background:#ffffff18;color:white}button:disabled{opacity:.45;cursor:default}
 button:focus-visible,input:focus-visible,select:focus-visible{outline:2px solid var(--accent)}
 svg{height:16px;width:16px;flex-shrink:0}
 .top{justify-content:space-between;gap:3px}
 .brand{display:flex;align-items:center;gap:6px;font-size:15px;font-weight:700;letter-spacing:-.5px;padding:6px 6px 6px 2px;cursor:move;user-select:none;touch-action:none;flex:1}
 .brand svg{color:var(--accent);width:20px;height:20px}
 .clock{justify-content:space-between;color:#d0d8e4;padding:2px 4px 0;font-variant-numeric:tabular-nums;font-size:12px}
 .clock button{font-weight:500;font-size:12px;padding-right:0;color:var(--accent)}
 .face{text-align:center;display:grid;justify-items:center;gap:7px;margin:12px 0 16px}
 .phase{color:var(--accent);font-size:11px;font-weight:700;letter-spacing:1.7px;text-transform:uppercase}
 .digits{font-size:62px;font-weight:590;line-height:1.03;letter-spacing:-.065em;font-variant-numeric:tabular-nums}
 .goal{font-size:12px;background:#0002;border-radius:40px;padding:2px;border:1px solid #ffffff20;gap:7px}
 .goal button{height:25px;color:var(--accent)}
 .goal input{color:white;background:#ffffff0b;border-radius:5px;width:42px;text-align:center;font-size:15px;font-weight:650;padding:2px}
 .goal input::-webkit-inner-spin-button,.goal input::-webkit-outer-spin-button{appearance:none}
 label{gap:4px}
 .note{color:#becbd8;font-size:12px;max-width:100%;margin:1px 0}
 .tools{gap:10px;margin-top:5px;display:grid;grid-template-columns:32px auto 32px}
 .tools button{grid-area:1 / 1}
 .tools .main{grid-area:1 / 2;background:var(--accent);color:#0e1719;height:39px;padding:0 19px;min-width:132px}
 .tools .next{grid-area:1 / 3}
 .main:hover{filter:brightness(1.1)}
 .dock{background:color-mix(in srgb,var(--bg) 76%,transparent);border:1px solid #ffffff19;padding:6px;border-radius:17px;justify-content:space-between;gap:4px;width:100%}
 .dock .track{flex:1;min-width:0;max-width:100%;font-size:12px;padding:0 6px;overflow:hidden;justify-content:flex-start}
 .track span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
 .song{gap:1px}
 .song .play{background:#f1f9f6;color:#101b20}
 .drawer{background:var(--bg);padding:10px;border-radius:14px;margin-top:7px;gap:8px;font-size:12px}
 .drawer input,.drawer select{accent-color:var(--accent);background:var(--panel);border-radius:8px;padding:5px;max-width:55%;min-width:0}
 .today{display:grid;grid-template-columns:1fr 1fr;gap:7px 12px;font-variant-numeric:tabular-nums}
 .today span{display:flex;align-items:center;justify-content:space-between;gap:4px;color:#c8ced9}
 .today b{color:var(--accent);font-size:13px}
 .lefttime button{gap:3px;font-size:12px}
 .lefttime input{width:47px}
 .drawer option{background:var(--panel)}
 .drawer button{color:var(--accent)}
 .drawer input[type=range]{width:105px;padding:0}
 .message{padding:6px;color:#ffce98;font-size:12px}
 .collapsed{width:213px;padding:6px 9px;border-radius:30px}
 .collapsed .face,.collapsed .clock,.collapsed .dock,.collapsed .drawer,.collapsed .extra{display:none}
 .collapsed .brand {font-size:14px;letter-spacing:0;font-variant-numeric:tabular-nums}
 .full{display:flex;flex-direction:column;justify-content:space-between;position:fixed;inset:0;width:100vw;height:100dvh;max-height:none;border:none;border-radius:0;padding:clamp(15px,4vh,52px) clamp(14px,4vw,62px);overflow:auto}
 .full .digits{font-size:min(24vw,29vh);font-weight:570}
 .full .face{gap:clamp(8px,2vh,28px);margin:auto 0;padding:16px 0}
 .full .clock,.full .clock button{font-size:clamp(15px,2vh,22px);gap:12px}
 .full .phase,.full .note{font-size:clamp(13px,2vh,18px)}
 .full .main{height:48px;font-size:16px;min-width:160px}
 .full .dock{align-self:center;width:min(100%,700px);border-radius:24px;padding:10px 14px;display:grid;grid-template-columns:minmax(0,1fr) auto minmax(0,1fr)}
 .full .dock .r:last-child{justify-self:end}
 .full .drawer,.full .message{width:min(360px,100%);align-self:center}
 .full .song {gap:6px}
 .full .song button{height:34px;width:34px}
 .full .brand{cursor:default;font-size:19px}
 .full .top button{width:38px;height:38px}
 .full .top svg{width:19px;height:19px}
 .full .dock input{accent-color:var(--accent);max-width:8vw;margin:0 6px}
 @media(max-width:500px){.full .dock input{display:none}.full .song {gap:1px}.full .dock{padding:7px}}
 `
  if (typeof CSSStyleSheet !== 'undefined' && 'adoptedStyleSheets' in root) {
    try {
      const sheet = new CSSStyleSheet()
      sheet.replaceSync(styles.textContent)
      root.adoptedStyleSheets = [sheet]
      styles.remove()
    } catch {}
  }
  const icon = (name) => {
    const ns = 'http://www.w3.org/2000/svg'
    const svg = document.createElementNS(ns, 'svg'),
      path = document.createElementNS(ns, 'path')
    for (const [k, v] of Object.entries({
      viewBox: '0 0 24 24',
      'stroke-width': '1.8',
      stroke: 'currentColor',
      fill: ['skip', 'prev', 'toggleTrack', 'pause', 'play'].includes(name) ? 'currentColor' : 'none',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'aria-hidden': 'true',
    }))
      svg.setAttribute(k, v)
    path.setAttribute('d', paths[name])
    svg.append(path)
    return svg
  }
  const symbol = (button, name, title, text = '') => {
    const key = name + title + text
    if (button.dataset.symbol === key) return
    button.dataset.symbol = key
    button.title = title
    button.setAttribute('aria-label', title)
    button.replaceChildren(icon(name), ...(text ? [text] : []))
  }
  const button = (parent, name, label, act, cls = '') => {
    const b = el('button', parent, cls)
    b.type = 'button'
    symbol(b, name, label)
    b.onclick = () => {
      Promise.resolve()
        .then(() => act())
        .catch(report)
    }
    return b
  }
  let state = initial,
    full = false,
    collapsed = false,
    dirty = false,
    closed = false,
    busy = false,
    revision = 0,
    previewTimer,
    toastTimer,
    lastPoll = 0
  const panel = el('section', root, 'panel')
  panel.tabIndex = -1
  panel.setAttribute('role', 'region')
  panel.setAttribute('aria-label', 'Flowtone focus controls')
  const top = el('div', panel, 'top')
  const brand = el('div', top, 'brand')
  brand.append(icon('wave'))
  brand.title = 'Drag to move'
  const name = el('span', brand, '', 'Flowtone')
  button(
    top,
    'palette',
    'Change theme',
    () => {
      const names = Object.keys(themes)
      return action('theme', { name: names[(names.indexOf(state.theme) + 1) % names.length] })
    },
    'extra',
  )
  button(top, 'open', 'Open studio in this window', () => openStudio(), 'extra')
  const fold = button(top, 'minus', 'Minimize', () => collapse(!collapsed))
  const expand = button(top, 'expand', 'Full screen', () => fullscreen(), 'extra')
  button(top, 'close', 'Close overlay', () => dispose())
  const clock = el('div', panel, 'r clock')
  const localTime = el('time', clock)
  const moon = button(clock, 'moon', 'Set bedtime', () => {
    summary.hidden = true
    stats.setAttribute('aria-expanded', 'false')
    bed.hidden = !bed.hidden
    audio.hidden = true
    bedInput.value = state.bedAt ? hm(state.bedAt) : '23:00'
    clear.hidden = !state.bedAt
    fit()
  })
  const stats = button(clock, 'stats', 'Today’s study summary', async () => {
    bed.hidden = audio.hidden = true
    summary.hidden = !summary.hidden
    await today()
    fit()
  })
  const summary = el('div', panel, 'drawer today')
  summary.hidden = true
  const numbers = {}
  for (const [field, title] of [
    ['study', 'Study'],
    ['sessions', 'Sessions'],
    ['breakTime', 'Rest'],
    ['breaks', 'Breaks'],
  ]) {
    const pair = el('span', summary, '', title)
    numbers[field] = el('b', pair, '', '–')
  }
  async function today() {
    stats.setAttribute('aria-expanded', String(!summary.hidden))
    if (summary.hidden || closed) return
    const data = await send('today')
    for (const field in numbers) numbers[field].textContent = data[field]
  }
  const bed = el('div', panel, 'r drawer')
  bed.hidden = true
  const bedInput = el('input', bed)
  bedInput.type = 'time'
  bedInput.setAttribute('aria-label', 'Bedtime')
  const clear = button(bed, 'trash', 'Clear bedtime', () => setBed(''))
  button(bed, 'check', 'Save bedtime', () => {
    if (bedInput.value) return setBed(bedInput.value)
    report(Error('Select a time.'))
  })
  const face = el('div', panel, 'face')
  const phase = el('span', face, 'phase')
  const digits = el('div', face, 'digits')
  digits.setAttribute('role', 'timer')
  const goal = el('div', face, 'goal')
  button(goal, 'minus', 'Five minutes less', () => adjust(-5))
  const label = el('label', goal, '', 'Focus')
  const minutes = el('input', label)
  Object.assign(minutes, { type: 'number', min: '1', max: '720', required: true, step: '1' })
  minutes.setAttribute('aria-label', 'Focus minutes')
  label.append(' min')
  button(goal, 'plus', 'Five minutes more', () => adjust(5))
  const live = el('div', face, 'goal lefttime')
  const less = button(live, 'minus', 'Remove one minute', () => action('adjust', { delta: -1 }))
  const editTime = button(live, 'edit', 'Set time remaining', () => editLeft())
  symbol(editTime, 'edit', 'Set time remaining', 'Time left')
  const leftInput = el('input', live)
  Object.assign(leftInput, { type: 'number', min: 1, required: true, step: 1, hidden: true })
  leftInput.setAttribute('aria-label', 'Minutes remaining')
  const saveLeft = button(live, 'check', 'Apply remaining minutes', () => saveTime())
  saveLeft.hidden = true
  const more = button(live, 'plus', 'Add one minute', () => action('adjust', { delta: 1 }))
  function editLeft(open = true) {
    leftInput.hidden = saveLeft.hidden = !open
    more.hidden = less.hidden = editTime.hidden = open
    if (open) {
      leftInput.max = state.isBreak ? 90 : 720
      leftInput.value = Math.max(
        1,
        Math.ceil((state.end ? state.end - Date.now() : state.left) / 60000),
      )
      leftInput.focus()
      leftInput.select()
    }
  }
  async function saveTime() {
    if (!leftInput.reportValidity()) return
    await action('adjust', { minutes: +leftInput.value })
    editLeft(false)
  }
  leftInput.onkeydown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      saveTime().catch(report)
    }
    if (e.key === 'Escape') editLeft(false)
  }
  const note = el('div', face, 'note')
  const controls = el('div', face, 'tools')
  const reset = button(controls, 'reset', 'Reset timer', () => action('reset'))
  const toggle = button(controls, 'play', 'Start focus', () => start(), 'main')
  const skip = button(controls, 'skip', 'Skip timer interval', () => action('skip'), 'next')
  const dock = el('div', panel, 'dock')
  const track = button(dock, 'music', 'Open audio studio', () => openStudio(), 'track')
  const trackName = el('span', track)
  const song = el('div', dock, 'r song')
  const prev = button(song, 'prev', 'Previous track', () => play('prev'))
  const playPause = button(song, 'toggleTrack', 'Play or pause song', () => play('play'), 'play')
  const next = button(song, 'skip', 'Next track', () => play('next'))
  const end = el('div', dock, 'r')
  const mute = button(end, 'volume', 'Mute mix', () => action('mute'))
  const volume = el('input', end)
  Object.assign(volume, { type: 'range', min: '0', max: '100' })
  volume.setAttribute('aria-label', 'Player volume')
  volume.hidden = true
  button(end, 'sliders', 'Mix settings', () => {
    summary.hidden = true
    stats.setAttribute('aria-expanded', 'false')
    audio.hidden = !audio.hidden
    bed.hidden = true
    fit()
  })
  const audio = el('div', panel, 'r drawer')
  audio.hidden = true
  const mode = el('select', audio)
  mode.setAttribute('aria-label', 'Mix preset')
  for (const key of ['Original', 'Instrumental', 'Vocals', 'Deep focus', 'Custom']) {
    const option = el('option', mode, '', key)
    option.value = key
    option.disabled = key === 'Custom'
  }
  const smallVolume = el('input', audio)
  Object.assign(smallVolume, { type: 'range', min: '0', max: '100' })
  smallVolume.setAttribute('aria-label', 'Mix volume')
  button(audio, 'open', 'All settings', () => openStudio())
  const message = el('div', panel, 'message')
  message.hidden = true
  message.setAttribute('role', 'status')
  const hm = (stamp) =>
    [new Date(stamp).getHours(), new Date(stamp).getMinutes()]
      .map((n) => String(n).padStart(2, '0'))
      .join(':')
  const shortTime = (stamp) =>
    new Date(stamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  const valid = () => Number.isInteger(+minutes.value) && +minutes.value >= 1 && +minutes.value <= 720
  function report(e) {
    message.textContent = e.message || 'Action unavailable.'
    message.hidden = false
    clearTimeout(toastTimer)
    toastTimer = setTimeout(() => (message.hidden = true), 5000)
  }
  function times() {
    const now = Date.now()
    localTime.textContent = shortTime(now)
    const diff = Math.ceil((state.bedAt - now) / 60000)
    const text = !state.bedAt
      ? 'Set bedtime'
      : diff <= 0
        ? 'Bedtime reached'
        : [diff >= 60 ? Math.floor(diff / 60) + 'h' : '', diff % 60 ? (diff % 60) + 'm' : '']
            .filter(Boolean)
            .join(' ') + ' to bed'
    symbol(moon, 'moon', state.bedAt ? 'Bedtime · ' + shortTime(state.bedAt) : 'Set bedtime', text)
    const sec = Math.max(0, Math.ceil((state.end ? state.end - now : state.left) / 1000))
    const time = [Math.floor(sec / 60), sec % 60].map((n) => String(n).padStart(2, '0')).join(':')
    less.disabled = sec <= 60
    more.disabled =
      sec + 60 > (state.isBreak ? 90 : 720) * 60 ||
      !!(state.stop && (state.end || now + state.left) + 60000 > state.stop)
    digits.textContent = time
    name.textContent = collapsed ? state.phase + ' ' + time : 'Flowtone'
  }
  function render(data) {
    const pending = dirty && !data.active && state.id === data.id
    if (state.id !== data.id) editLeft(false)
    state = data
    if (!pending) dirty = false
    const colors = themes[data.theme] || themes.Tide
    ;['bg', 'panel', 'accent', 'edge', 'other', 'wash'].forEach((key, i) =>
      panel.style.setProperty('--' + key, colors[i]),
    )
    if (!dirty && root.activeElement !== minutes) minutes.value = data.focus
    goal.hidden = data.active
    live.hidden = !data.active || data.waiting
    today().catch(report)
    phase.textContent = data.phase + (data.rounds > 1 ? ' · ' + data.round + ' / ' + data.rounds : '')
    note.textContent = dirty && !valid() ? 'Enter 1–720 whole minutes.' : data.note
    note.style.color = data.bedWarning && !data.active ? '#ffc691' : ''
    symbol(toggle, data.playing ? 'pause' : 'play', data.action, data.action)
    toggle.disabled = busy || (dirty && !valid())
    reset.hidden = !data.active && !data.done
    skip.hidden = !data.active || data.waiting
    song.hidden = !data.connected && !data.local
    prev.hidden = next.hidden = !data.connected
    symbol(
      playPause,
      data.local ? (data.playingFile ? 'pause' : 'play') : 'toggleTrack',
      'Play or pause song',
    )
    symbol(mute, data.muted ? 'muted' : 'volume', data.muted ? 'Unmute mix' : 'Mute mix')
    trackName.textContent = data.audioTitle || 'Music'
    track.title = data.audioTitle || 'Open sources in studio'
    if (root.activeElement !== mode) mode.value = data.preset
    for (const v of [volume, smallVolume]) if (root.activeElement !== v) v.value = data.master
    times()
  }
  async function send(cmd, fields = {}) {
    const res = await runtime.sendMessage({
      to: 'worker',
      type: 'mini',
      cmd,
      expected: state.id,
      ...fields,
    })
    if (!res || res.error) throw Error(res?.error || 'Reopen Flowtone to reconnect.')
    return res
  }
  async function refresh() {
    if (closed || busy) return
    lastPoll = Date.now()
    const ref = ++revision
    const preview = dirty && valid()
    const view = await send(
      preview ? 'preview' : 'status',
      preview ? { minutes: +minutes.value } : {},
    )
    if (ref === revision && !closed) render(view)
  }
  async function action(cmd, fields = {}) {
    if (busy) return
    busy = true
    revision++
    toggle.disabled = true
    try {
      const next = await send(cmd, fields)
      if (cmd === 'start' || cmd === 'reset') dirty = false
      if (!closed && cmd !== 'studio') render(next)
    } finally {
      busy = false
      toggle.disabled = dirty && !valid()
      if (dirty && !closed) refresh().catch(report)
    }
  }
  function start() {
    if (dirty && !state.active) {
      if (!valid()) return minutes.reportValidity()
      return action('start', { minutes: +minutes.value })
    }
    return action('toggle')
  }
  async function openStudio() {
    if (full) await fullscreen()
    await action('studio', dirty && valid() ? { minutes: +minutes.value } : {})
    dirty = false
  }
  const play = (key) => (state.local ? action('transport') : action('player', { action: key }))
  async function setBed(value) {
    await action('bed', { value })
    bed.hidden = true
  }
  function adjust(delta) {
    minutes.value = Math.max(1, Math.min(720, (+minutes.value || 0) + delta))
    edit()
  }
  function edit() {
    dirty = true
    revision++
    clearTimeout(previewTimer)
    toggle.disabled = !valid()
    if (!valid()) {
      note.textContent = 'Enter 1–720 whole minutes.'
      return
    }
    previewTimer = setTimeout(() => refresh().catch(report), 100)
  }
  minutes.oninput = edit
  minutes.onfocus = () => minutes.select()
  minutes.onkeydown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      start().catch(report)
    }
  }
  mode.onchange = () => action('mix', { name: mode.value }).catch(report)
  for (const input of [smallVolume, volume])
    input.onchange = () => action('volume', { value: +input.value }).catch(report)
  function collapse(value) {
    collapsed = value
    panel.classList.toggle('collapsed', value)
    symbol(fold, value ? 'plus' : 'minus', value ? 'Restore timer' : 'Minimize')
    times()
    fit()
  }
  function setFull(on) {
    full = on
    panel.classList.toggle('full', on)
    fold.hidden = on
    volume.hidden = !on
    symbol(expand, on ? 'shrink' : 'expand', on ? 'Exit full screen' : 'Full screen')
    fit()
  }
  async function fullscreen() {
    if (full) {
      if (document.fullscreenElement === host) await document.exitFullscreen()
      setFull(false)
      return
    }
    try {
      await host.requestFullscreen()
    } catch {
      report(Error('Using page view. Browser fullscreen is unavailable.'))
    }
    setFull(true)
  }
  function syncFull() {
    setFull(document.fullscreenElement === host)
  }
  function fit() {
    if (full || closed) return
    const box = host.getBoundingClientRect()
    if (host.style.left || box.left < 0 || box.top < 0) place(box.left, box.top)
  }
  function place(x, y) {
    const box = host.getBoundingClientRect()
    for (const [key, v] of Object.entries({
      right: 'auto',
      bottom: 'auto',
      left: Math.max(4, Math.min(x, innerWidth - box.width - 6)) + 'px',
      top: Math.max(4, Math.min(y, innerHeight - box.height - 6)) + 'px',
    }))
      host.style.setProperty(key, v, 'important')
  }
  let drag
  brand.onpointerdown = (e) => {
    if (full || e.button !== 0) return
    const box = host.getBoundingClientRect()
    drag = { x: e.clientX - box.left, y: e.clientY - box.top }
    brand.setPointerCapture(e.pointerId)
  }
  brand.onpointermove = (e) => {
    if (drag) place(e.clientX - drag.x, e.clientY - drag.y)
  }
  brand.onlostpointercapture = brand.onpointerup = brand.onpointercancel = () => (drag = null)
  const wake = () => {
    if (!document.hidden) refresh().catch(report)
  }
  const pulse = setInterval(() => {
    if (!host.isConnected || !runtime.id) {
      dispose()
      return
    }
    if (document.hidden) return
    times()
    const now = Date.now()
    if (!busy && state.end && now >= state.end && now - lastPoll > 500) {
      lastPoll = now
      action('tick').catch(report)
    } else if (now - lastPoll >= 4000) refresh().catch(report)
  }, 500)
  function dispose() {
    if (closed) return
    closed = true
    if (document.fullscreenElement === host) document.exitFullscreen().catch(() => {})
    clearInterval(pulse)
    clearTimeout(previewTimer)
    clearTimeout(toastTimer)
    document.removeEventListener('visibilitychange', wake)
    document.removeEventListener('fullscreenchange', syncFull)
    window.removeEventListener('resize', fit)
    host.remove()
    delete globalThis.__flowtoneMini
  }
  panel.addEventListener('keydown', (e) => {
    e.stopPropagation()
    if (e.key === 'Escape') {
      if (!bed.hidden || !audio.hidden || !summary.hidden) {
        summary.hidden = true
        stats.setAttribute('aria-expanded', 'false')
        bed.hidden = audio.hidden = true
        return
      }
      if (full && document.fullscreenElement !== host) setFull(false)
      return
    }
    if (
      e.repeat ||
      e.isComposing ||
      e.metaKey ||
      e.ctrlKey ||
      e.altKey ||
      e.target.closest('input,select,textarea')
    )
      return
    const key = e.key.toLowerCase()
    const target =
      key === '+'
        ? more
        : e.shiftKey
          ? { arrowleft: prev, arrowright: next, r: reset }[key]
          : {
              ' ': toggle,
              k: playPause,
              n: skip,
              f: expand,
              b: moon,
              e: editTime,
              h: stats,
              '-': less,
              '=': more,
              m: mute,
              t: top.querySelector('button'),
            }[key]
    if (
      !target ||
      target.hidden ||
      collapsed ||
      target.closest('[hidden]') ||
      (key === ' ' && e.target.closest('button:focus-visible'))
    )
      return
    e.preventDefault()
    target.click()
  })
  for (const evt of [
    'keyup',
    'keypress',
    'click',
    'pointerdown',
    'pointerup',
    'mousedown',
    'mouseup',
    'input',
    'change',
  ])
    panel.addEventListener(evt, (e) => e.stopPropagation())
  document.addEventListener('visibilitychange', wake)
  document.addEventListener('fullscreenchange', syncFull)
  window.addEventListener('resize', fit)
  document.documentElement.append(host)
  globalThis.__flowtoneMini = {
    alive: () => host.isConnected,
    reopen(data) {
      render(data)
      if (collapsed) collapse(false)
    },
  }
  render(initial)
  if (initialError) report(Error(initialError))
  return true
}
