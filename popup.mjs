import { paths } from './icons.mjs'
import { applyTheme } from './themes.mjs'
import { clock, progress } from './core.mjs'
import { duration } from './history.mjs'
import { sessionView } from './focus.mjs'
import { displayTime, overdue } from './presence.mjs'

const $ = (id) => document.getElementById(id)
const toggle = $('toggle')
let timer,
  prefs,
  view,
  tab,
  pending = false,
  reading = false,
  again = false,
  lastRead = 0
function icon(node, key) {
  if (node.firstChild && node.dataset.icon === key) return
  node.dataset.icon = key
  node.setAttribute('aria-hidden', 'true')
  node.innerHTML =
    '<svg viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" fill="' +
    (['play', 'pause'].includes(key) ? 'currentColor' : 'none') +
    '"><path d="' +
    paths[key] +
    '"/></svg>'
}
for (const i of document.querySelectorAll('[data-icon]')) icon(i, i.dataset.icon)
function note(message = '', error = false) {
  $('note').hidden = !message
  $('note').classList.toggle('error', error)
  $('note').textContent = message
}
async function send(type, args = {}) {
  const result = await chrome.runtime.sendMessage({ to: 'worker', type, ...args })
  if (!result || result.error) throw Error(result?.error || 'Reopen Flowtone to reconnect.')
  return result
}
function render() {
  if (!timer) return
  const now = displayTime(timer, Date.now())
  view = sessionView(prefs, timer, now)
  const stats = progress(timer, prefs, now)
  const label = timer.phase === 'break' ? 'Break' : 'Focus'
  $('phase').textContent =
    (timer.paused ? label + ' paused' : view.phase) +
    (view.rounds > 1 && !view.done ? ' · ' + view.round + ' / ' + view.rounds : '')
  $('time').textContent = clock(view.end ? view.end - now : view.left)
  $('detail').textContent = view.note
  $('study').textContent = duration(stats.focus)
  $('breaks').textContent = duration(stats.break)
  icon(toggle.querySelector('i'), view.playing ? 'pause' : 'play')
  toggle.querySelector('span').textContent = view.playing
    ? 'Pause ' + label.toLowerCase()
    : view.action
  toggle.disabled = pending
}
async function load() {
  if (reading || pending) {
    again = true
    return
  }
  reading = true
  try {
    const data = await send('snapshot')
    lastRead = Date.now()
    timer = data.timer
    prefs = data.prefs
    applyTheme(document.documentElement, prefs.theme)
    render()
  } catch (e) {
    note(e.message, true)
  } finally {
    reading = false
    if (again && !pending) {
      again = false
      queueMicrotask(load)
    }
  }
}
toggle.onclick = async () => {
  if (!view || pending) return
  pending = true
  toggle.disabled = true
  const cmd = view.playing ? 'pause' : view.paused ? 'resume' : 'toggle'
  try {
    await send('time', { cmd, expected: view.id })
  } catch (e) {
    note(e.message, true)
  } finally {
    pending = false
    again = false
    await load()
  }
}
async function target() {
  const [current] = await chrome.tabs.query({ active: true, currentWindow: true })
  tab = current
  const eligible = /^(https?:|file:|blob:https?:)/.test(tab?.url || '')
  $('mini').disabled = $('mix').disabled = !eligible
  if (!eligible) note('Timer controls work here. Open a regular page to use Mini or mix audio.')
}
for (const mode of ['studio', 'mini', 'mix'])
  $(mode).onclick = async () => {
    const button = $(mode)
    button.disabled = true
    try {
      await send('toolbar', {
        mode,
        tabId: tab?.id,
        windowId: tab?.windowId ?? chrome.windows.WINDOW_ID_CURRENT,
      })
      window.close()
    } catch (e) {
      note(e.message, true)
      button.disabled = false
    }
  }
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && (changes.timer || changes.prefs)) load()
})
setInterval(() => {
  if (!timer || pending || reading) return
  if (
    overdue(timer, Date.now()) ||
    Date.now() - lastRead >= 12000 ||
    (view?.end && Date.now() >= view.end)
  )
    load()
  else render()
}, 400)
target().catch((e) => note(e.message, true))
load()
