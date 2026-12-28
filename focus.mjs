import {
  defaults,
  durationPreset,
  longBreak,
  breakMins,
  focusMins,
  ms,
  formatMinutes,
  nextClock,
} from './core.mjs'
import { totals } from './planner.mjs'

// A typed goal is always net focus. Preserve exact 40-minute rounds when practical.
// Redistribute a very short last round instead of adding an extra break for a minute.
export function autoFocus(minutes) {
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 720)
    throw Error('Enter 1–720 whole minutes.')
  if (minutes === 180 || minutes === 360) return durationPreset(minutes, 'focus')
  let work = minutes <= 40 ? minutes : Math.max(40, Math.ceil(minutes / 16))
  const rounds = Math.ceil(minutes / work)
  let last = minutes - work * (rounds - 1)
  if (rounds > 1 && last < Math.min(20, work / 2)) {
    work = Math.floor(minutes / rounds)
    last = minutes - work * (rounds - 1)
  }
  const rest = work < 35 ? 5 : 10
  return {
    block: minutes,
    countBy: 'focus',
    work,
    rounds,
    lastWork: last === work ? 0 : last,
    rest,
    longRest: rest === 5 ? 15 : 20,
    every: 3,
  }
}
export function initialPrefs(prefs) {
  return { ...defaults, bedAt: 0, ...(prefs || autoFocus(40)) }
}
export function bedValue(value, now = Date.now()) {
  if (value === '') return 0
  if (!/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(value)) throw Error('Choose a bedtime.')
  return nextClock(value, now)
}
export function bedText(at, now = Date.now()) {
  if (!at) return 'Set bedtime'
  if (at <= now) return 'Bedtime reached'
  return formatMinutes(Math.ceil((at - now) / 60000)) + ' to bed'
}
export const timerId = (t) =>
  [t.phase, t.sessionStart || 0, t.round, t.end, t.paused ? 1 : 0, t.left, t.awayAt ?? ''].join('/')
export const shortClock = (at) =>
  new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
export function sessionView(s, t, now = Date.now()) {
  const active = !['idle', 'done'].includes(t.phase)
  const waiting = t.phase === 'waiting'
  const breakNow = t.phase === 'break'
  const complete = t.phase === 'done'
  const { focus, rest, total } = totals(s)
  const planEnd = now + 60000 * total
  const bedWarning = s.bedAt > now && planEnd > s.bedAt
  const rows =
    s.rounds > 1 ? s.rounds + ' rounds · ' + formatMinutes(rest) + ' breaks' : 'Single round'
  const preview = rows + ' · ' + (bedWarning ? 'Past bedtime · ' : '') + 'Ends ' + shortClock(planEnd)
  const next = breakNow
    ? 'Next · ' + focusMins(s, t.round + 1) + ' min focus'
    : t.round === s.rounds
      ? 'Final round'
      : 'Next · ' + breakMins(s, t.round) + ' min ' + (longBreak(s, t.round) ? 'long break' : 'break')
  const paused = t.paused
  const playing = active && !paused && !waiting
  return {
    id: timerId(t),
    active,
    waiting,
    playing,
    paused,
    round: t.round,
    rounds: s.rounds,
    focus,
    rest,
    total,
    end: active && !paused ? Math.min(t.end, t.stop || Infinity) : 0,
    left: paused ? t.left : complete ? 0 : ms(s, 'focus'),
    phase: paused
      ? 'Paused'
      : complete
        ? 'Finished'
        : waiting
          ? 'Starts in'
          : breakNow
            ? longBreak(s, t.round)
              ? 'Long break'
              : 'Short break'
            : 'Focus',
    action: waiting
      ? 'Start now'
      : paused
        ? 'Resume'
        : playing
          ? 'Pause'
          : complete
            ? 'Start again'
            : 'Start focus',
    stop: t.stop || 0,
    recovered: t.awayAt != null,
    note: t.missedSchedule
      ? 'Schedule cleared · Start when ready'
      : t.awayAt != null
        ? 'Auto-paused · Resume when ready'
        : active
          ? next
          : complete
            ? 'Session finished'
            : preview,
    preview,
    bedWarning,
    bedAt: s.bedAt || 0,
    done: complete,
  }
}
