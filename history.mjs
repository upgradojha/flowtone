import { displayTime } from './presence.mjs'
import { advance, booked } from './core.mjs'

const pad = (n) => String(n).padStart(2, '0')
export function dayKey(stamp = Date.now()) {
  const d = new Date(stamp)
  return [d.getFullYear(), pad(d.getMonth() + 1), pad(d.getDate())].join('-')
}
const blank = () => ({ focus: 0, break: 0, paused: 0, sessions: 0, breaks: 0, rounds: 0 })
const fields = Object.keys(blank())
function add(target, row) {
  for (const k of fields) target[k] += row[k] || 0
  return target
}
// Use calendar midnights. A local day can have a different length at a DST change.
function split(days, from, to, kind) {
  while (from < to) {
    const next = new Date(from)
    next.setHours(24, 0, 0, 0)
    const bound = Math.min(+next, to)
    const row = (days[dayKey(from)] ??= blank())
    row[kind] += bound - from
    from = bound
  }
}
// Materialize the active and prior intervals using only the timer's elapsed data.
// Legacy sessions can have total pause time without exact pause windows.
export function recordFor(timer, prefs, now = Date.now()) {
  now = displayTime(timer, now)
  const t = advance(timer, prefs, now)
  if (t.sessionStart == null || ['idle', 'waiting'].includes(t.phase)) return null
  const days = {}
  let cursor = t.sessionStart,
    counted = false
  for (const r of booked(t, prefs, now)) {
    // Preserve the actual calendar of resumed work. Time with Chrome
    // closed consumes wall time only, never a study, break or manual pause.
    const gaps = [
      ...(r.pauseWindows || []).map(([a, b]) => [a, b, true]),
      ...(r.awayWindows || []).map(([a, b]) => [a, b, false]),
    ].sort((a, b) => a[0] - b[0])
    let focusLeft = r.used,
      pauseLeft = r.pausedMs,
      first,
      last
    function count(amount) {
      if (amount <= 0) return
      first ??= cursor
      split(days, cursor, cursor + amount, r.phase)
      cursor += amount
      last = cursor - 1
      focusLeft -= amount
    }
    for (const [a, b, isPause] of gaps) {
      count(Math.min(focusLeft, Math.max(0, a - cursor)))
      if (isPause) {
        const size = Math.min(pauseLeft, Math.max(0, b - Math.max(a, cursor)))
        split(days, cursor, cursor + size, 'paused')
        pauseLeft -= size
        cursor += size
      } else cursor += Math.max(0, b - a)
    }
    count(focusLeft)
    split(days, cursor, cursor + pauseLeft, 'paused')
    cursor += pauseLeft
    if (first != null) {
      const row = days[dayKey(first)]
      if (r.phase === 'focus' && !counted) {
        row.sessions++
        counted = true
      }
      if (r.phase === 'break') row.breaks++
      if (r.phase === 'focus' && r.reason === 'complete') days[dayKey(last)].rounds++
    }
  }
  if (!Object.values(days).some((day) => day.focus || day.break)) return null
  return { start: t.sessionStart, end: cursor, days }
}
// Timer and summary are written in a single storage operation by the background worker.
// Saving the same session twice (finish, followed by reset) must be idempotent.
export function archive(ledger = {}, entry) {
  if (!entry || ledger[entry.start]) return ledger
  return { ...ledger, [entry.start]: entry }
}
export function rangeFor(period, anchor) {
  const d = new Date(anchor + 'T12:00:00')
  if (!Number.isFinite(+d) || dayKey(d) !== anchor) throw Error('Choose a valid date.')
  if (period === 'all') return { from: '', to: '9999-12-31' }
  if (period === 'day') return { from: anchor, to: anchor }
  if (period === 'week') {
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7))
    const from = dayKey(d)
    d.setDate(d.getDate() + 6)
    return { from, to: dayKey(d) }
  }
  if (period !== 'month') throw Error('Unknown period.')
  d.setDate(1)
  const from = dayKey(d)
  d.setMonth(d.getMonth() + 1, 0)
  return { from, to: dayKey(d) }
}
export function shiftDate(period, anchor, n) {
  const date = new Date(anchor + 'T12:00:00')
  if (period === 'month') date.setMonth(date.getMonth() + n, 1)
  else date.setDate(date.getDate() + n * (period === 'week' ? 7 : 1))
  return dayKey(date)
}
export function summarize(ledger, live, period = 'day', anchor = dayKey()) {
  const range = rangeFor(period, anchor)
  const byDay = {},
    entries = []
  const total = blank()
  const records = Object.values(ledger || {})
  if (live && !ledger?.[live.start]) records.push(live)
  for (const r of records) {
    const stats = blank()
    for (const [date, row] of Object.entries(r.days)) {
      if (date < range.from || date > range.to) continue
      add((byDay[date] ??= blank()), row)
      add(stats, row)
      add(total, row)
    }
    if (stats.focus || stats.break || stats.paused || (period === 'day' && r.originalDays?.[anchor]))
      entries.push({ ...stats, start: r.start, end: r.end })
  }
  return {
    range,
    total,
    entries: entries.sort((a, b) => b.start - a.start),
    days: Object.keys(byDay)
      .sort()
      .map((date) => ({ date, ...byDay[date] })),
  }
}
export function duration(ms) {
  const seconds = Math.floor(ms / 1000)
  const h = Math.floor(seconds / 3600),
    m = Math.floor(seconds / 60) % 60,
    sec = seconds % 60
  if (ms > 0 && seconds === 0) return '<1s'
  if (h) return h + 'h ' + pad(m) + 'm'
  return m ? m + 'm' + (sec ? ' ' + pad(sec) + 's' : '') : sec + 's'
}
export function csvFor(summary) {
  const data = [
    [
      'Local date',
      'Study seconds',
      'Sessions started',
      'Completed rounds',
      'Breaks started',
      'Break seconds',
      'Paused seconds',
    ],
  ]
  for (const r of summary.days)
    data.push([
      r.date,
      r.focus / 1000,
      r.sessions,
      r.rounds,
      r.breaks,
      r.break / 1000,
      r.paused / 1000,
    ])
  return data.map((row) => row.join(',')).join('\r\n') + '\r\n'
}

// Only the selected day's values in one archived run are corrected. Preserve
// the original numbers, including sub-second precision, for one-click restore.
export function correctDay(ledger, { start, date, version, values, restore = false }) {
  const entry = ledger?.[start]
  if (!entry || !Object.hasOwn(entry.days, date)) throw Error('Choose a saved session.')
  if ((entry.version || 0) !== version) throw Error('This session changed. Open it again.')
  const originalDays = { ...entry.originalDays }
  const source = originalDays[date] || entry.days[date]
  let row
  if (restore) {
    row = source
    delete originalDays[date]
  } else {
    row = { ...entry.days[date] }
    for (const key of ['focus', 'break', 'paused', 'rounds', 'breaks']) {
      const n = values?.[key]
      if (
        !Number.isSafeInteger(n) ||
        n < 0 ||
        n > (['rounds', 'breaks'].includes(key) ? 16 : 25 * 3600000)
      )
        throw Error('Check the time and counts.')
      row[key] = n
    }
    if (
      row.focus + row.break + row.paused > 25 * 3600000 ||
      (!row.focus && row.rounds) ||
      (!row.break && row.breaks)
    )
      throw Error('Check the totals. A zero duration needs a zero count.')
    row.sessions = row.focus ? source.sessions : 0
    originalDays[date] = source
  }
  return {
    ...ledger,
    [start]: { ...entry, version: version + 1, originalDays, days: { ...entry.days, [date]: row } },
  }
}
