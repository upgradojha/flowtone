// Timers measure time with a Chrome window open. A sleeping service worker
// is fine as long as its alarm or a view can confirm progress regularly.
import { advance, idle, ms } from './core.mjs'
export const beatMinutes = 0.5
export const gapLimit = 65000
export const activeClock = (t) => ['waiting', 'focus', 'break'].includes(t.phase)
export const monitoring = (t) => activeClock(t) && t.awayAt == null
export function overdue(t, now) {
  return monitoring(t) && Number.isFinite(t.seenAt) && (now < t.seenAt || now - t.seenAt > gapLimit)
}
export function displayTime(t, now) {
  return overdue(t, now) ? t.seenAt : now
}
// 1.4 has no checkpoint. Only the previous interval boundaries or the
// last explicit pause/resume can establish a lower bound for the open phase.
export function lastKnown(t) {
  if (Number.isFinite(t.seenAt)) return t.seenAt
  if (t.paused && t.pauseAt != null) return t.pauseAt
  const prior = (t.log || []).reduce((total, row) => total + row.used + row.pausedMs, 0)
  return Math.max(t.sessionStart + prior, t.pauseWindows?.at(-1)?.[1] || 0)
}
export function suspend(t, s, at, reason) {
  if (!monitoring(t)) return t
  if (t.phase === 'waiting') return { ...idle(), missedSchedule: true }
  const phase = advance(t, s, at)
  if (phase.phase === 'done') return phase
  const planned = phase.phaseMs ?? ms(s, phase.phase, phase.round)
  const manual = phase.paused && phase.pauseAt != null
  return {
    ...phase,
    awayAt: at,
    awayReason: reason,
    seenAt: at,
    left: phase.paused ? phase.left : Math.max(0, Math.min(planned, phase.end - at)),
    paused: true,
    pauseAt: null,
    pausedMs: (phase.pausedMs || 0) + (manual ? Math.max(0, at - phase.pauseAt) : 0),
    pauseWindows: manual
      ? [...(phase.pauseWindows || []), [phase.pauseAt, at]]
      : phase.pauseWindows || [],
  }
}
// Never advance across an unobserved gap. Explicit cutoffs still finish
// silently, even if the cutoff was reached while Chrome was closed.
export function observe(t, s, now, { sameSession = true, present = true, closing = false } = {}) {
  if (!activeClock(t)) return t
  if (t.awayAt != null) return advance(t, s, now)
  let result = t
  if (!sameSession || !Number.isFinite(t.seenAt) || overdue(t, now) || !present || closing) {
    const confirmedClose = closing && sameSession && Number.isFinite(t.seenAt) && !overdue(t, now)
    const at = confirmedClose ? now : lastKnown(t)
    const why = !sameSession ? 'restart' : !present || closing ? 'closed' : 'gap'
    result = suspend(t, s, at, why)
  }
  return result.awayAt != null ? advance(result, s, now) : result
}
