import { dayKey, recordFor, summarize, shiftDate, duration, csvFor } from './history.mjs'
import { shortClock } from './focus.mjs'

const label = (date, options = { month: 'short', day: 'numeric' }) =>
  new Date(date + 'T12:00:00').toLocaleDateString([], options)
export function setupSummary({ $, all, active, el, send, icon, notify, getLive }) {
  const panel = $('history'),
    toggle = $('historyBtn'),
    date = $('historyDate'),
    rows = $('historyRows')
  let ledger = {},
    period = 'day',
    selected = '',
    current,
    lastRows = '',
    version = 0
  const update = (value) => {
    ledger = value
    version++
    refresh()
  }
  const inputs = {
    focus: 'fixStudy',
    break: 'fixRest',
    paused: 'fixPause',
    rounds: 'fixRounds',
    breaks: 'fixBreaks',
  }
  let editing
  const multiplier = (k) => (['focus', 'break', 'paused'].includes(k) ? 60000 : 1)
  function edit(item, day) {
    const entry = ledger[item.start]
    const row = entry.days[day]
    editing = { start: item.start, date: day, version: entry.version || 0, row, shown: {} }
    $('correctDate').textContent = day + ' · Run started ' + shortClock(item.start)
    for (const [k, id] of Object.entries(inputs)) {
      const value = Number((row[k] / multiplier(k)).toFixed(3))
      editing.shown[k] = value
      $(id).value = String(value)
    }
    $('undoCorrection').hidden = !entry.originalDays?.[day]
    $('correction').showModal()
  }
  async function save(restore) {
    const { start, date, version, shown, row } = editing
    const values = {}
    for (const [k, id] of Object.entries(inputs)) {
      const n = Number($(id).value)
      values[k] = shown[k] === n ? row[k] : Math.round(n * multiplier(k))
    }
    $('saveCorrection').disabled = $('undoCorrection').disabled = true
    try {
      await send('correctDay', { start, date, version, values, restore })
      $('correction').close()
      notify(restore ? 'Original totals restored' : 'Study totals updated')
    } finally {
      $('saveCorrection').disabled = $('undoCorrection').disabled = false
    }
  }
  $('correctForm').onsubmit = (e) => {
    e.preventDefault()
    return save(false)
  }
  $('undoCorrection').onclick = () => save(true)
  function refresh(now = Date.now()) {
    if (panel.hidden) return
    const today = dayKey(now),
      anchor = selected || today
    const { s, t } = getLive()
    const live = recordFor(t, s, now)
    current = summarize(ledger, live, period, anchor)
    const { range, total, entries, days } = current
    for (const b of all('[data-period]')) active(b, b.dataset.period === period)
    $('calendarBar').hidden = period === 'all'
    $('later').disabled = range.to >= today
    date.max = today
    if (date.hidden) date.value = anchor
    $('when').textContent =
      period === 'week'
        ? label(range.from) + ' – ' + label(range.to)
        : period === 'month'
          ? label(anchor, { month: 'long', year: 'numeric' })
          : anchor === today
            ? 'Today'
            : label(anchor, { day: 'numeric', month: 'short', year: 'numeric' })
    $('studyTotal').textContent = duration(total.focus)
    $('studySessions').textContent = String(total.sessions)
    $('restTotal').textContent = duration(total.break)
    $('restCount').textContent = String(total.breaks)
    const bar = $('studySplit')
    bar.children[0].style.flexGrow = String(total.focus)
    bar.children[1].style.flexGrow = String(total.break)
    $('studyMeta').textContent =
      total.rounds +
      ' round' +
      (total.rounds === 1 ? '' : 's') +
      ' complete · ' +
      duration(total.paused) +
      ' paused'
    $('exportHistory').disabled = !days.length
    const bySession = period === 'day'
    const items = bySession ? entries : days.slice().reverse()
    const key = [version, period, anchor, items.length, live?.start, t.phase].join('/')
    const rebuild = lastRows !== key
    if (rebuild) {
      rows.replaceChildren()
      if (!items.length) rows.append(el('p', 'No time logged yet.'))
      items.forEach((item) => {
        const saved = bySession && ledger[item.start]?.days[anchor]
        const row = el(bySession && !saved ? 'div' : 'button', '')
        row.append(el('span', ''), el('strong', ''), el('small', ''))
        if (!bySession) row.onclick = () => choose('day', item.date)
        if (saved) {
          row.className = 'savedRun'
          row.title = 'Correct saved time'
          row.append(icon('edit'))
          row.onclick = () => edit(item, anchor)
        }
        rows.append(row)
      })
      lastRows = key
    }
    items.forEach((item, index) => {
      if (!rebuild && index > 0) return
      const row = rows.children[index]
      const running = bySession && live?.start === item.start && ['focus', 'break'].includes(t.phase)
      const title = bySession
        ? ledger[item.start]?.originalDays?.[anchor]
          ? shortClock(item.start) + ' · Edited'
          : shortClock(item.start) + ' – ' + (running ? 'Live' : shortClock(item.end))
        : label(item.date, { month: 'short', day: 'numeric', year: 'numeric' })
      row.children[0].textContent = title
      row.children[1].textContent = duration(item.focus) + ' study'
      row.children[2].textContent =
        item.breaks +
        ' break' +
        (item.breaks === 1 ? '' : 's') +
        ' · ' +
        duration(item.break) +
        ' rest' +
        (item.paused ? ' · ' + duration(item.paused) + ' paused' : '')
    })
  }
  function choose(mode, anchor = '') {
    period = mode
    selected = anchor >= dayKey() ? '' : anchor
    date.hidden = true
    $('when').hidden = false
    refresh()
  }
  for (const b of all('[data-period]')) b.onclick = () => choose(b.dataset.period)
  for (const [id, delta] of [
    ['earlier', -1],
    ['later', 1],
  ])
    $(id).onclick = () => choose(period, shiftDate(period, selected || dayKey(), delta))
  $('when').onclick = () => {
    date.hidden = false
    $('when').hidden = true
    date.focus()
    try {
      date.showPicker?.()
    } catch {}
  }
  date.onchange = () => {
    if (date.value && date.value <= dayKey()) choose(period, date.value)
  }
  date.onblur = () => {
    date.hidden = true
    $('when').hidden = false
  }
  toggle.onclick = async () => {
    panel.hidden = !panel.hidden
    toggle.setAttribute('aria-expanded', String(!panel.hidden))
    active(toggle, !panel.hidden)
    if (panel.hidden) return
    const ref = version
    const data = await chrome.storage.local.get('studyLedger')
    if (ref === version) update(data.studyLedger || {})
    else refresh()
  }
  $('closeHistory').onclick = () => {
    if (!panel.hidden) toggle.click()
    toggle.focus()
  }
  $('exportHistory').onclick = () => {
    refresh()
    if (!current?.days.length) return
    const url = URL.createObjectURL(new Blob([csvFor(current)], { type: 'text/csv;charset=utf-8' }))
    const link = el('a', '')
    link.href = url
    link.download =
      'Flowtone-' + (period === 'all' ? 'all' : current.range.from + '-' + period) + '.csv'
    panel.append(link)
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 15000)
  }
  return { refresh, update }
}
