import { ms, deadline } from './core.mjs'
import { timerId } from './focus.mjs'

export function assertCurrent(t, now, expected) {
  if (expected !== timerId(t) || (deadline(t) && deadline(t) <= now)) {
    throw Error('Timer changed. Reopen the interval editor.')
  }
}

// Keep the time already spent fixed. A new duration changes the deadline only.
// Leave the original start, pause windows, previous log and hard stop intact.
function resize(t, s, now, remaining) {
  const left = t.paused ? t.left : t.end - now
  const used = (t.phaseMs ?? ms(s, t.phase, t.round)) - left
  if (!Number.isFinite(remaining) || remaining <= 0)
    throw Error('That time has already elapsed. Choose more time or skip this interval.')
  if (t.stop && now + remaining > t.stop && remaining > left)
    throw Error('This would go past your scheduled stop.')
  return {
    ...t,
    phaseMs: used + remaining,
    ...(t.paused ? { left: remaining } : { end: now + remaining }),
  }
}

export function adjustInterval(t, s, now, expected, { delta, minutes }) {
  assertCurrent(t, now, expected)
  if (!['focus', 'break'].includes(t.phase)) throw Error('Start a focus or break interval first.')
  const left = t.paused ? t.left : t.end - now
  const limit = t.phase === 'focus' ? 720 : 90
  if (minutes != null) {
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > limit)
      throw Error('Choose 1–' + limit + ' minutes remaining.')
    return resize(t, s, now, minutes * 60000)
  }
  if (![-1, 1].includes(delta) || left + delta * 60000 > limit * 60000)
    throw Error('Choose up to ' + limit + ' minutes remaining.')
  return resize(t, s, now, left + delta * 60000)
}
export function editPlan(t, s, now, expected, patch) {
  assertCurrent(t, now, expected)
  const prefs = { ...s, ...patch }
  const minRounds = t.round + Number(t.phase === 'break')
  for (const [key, min, max] of [
    ['work', 1, 720],
    ['rounds', minRounds, 16],
    ['longRest', 1, 90],
    ['rest', 1, 60],
    ['lastWork', 0, 720],
  ]) {
    const value = prefs[key]
    if (!Number.isInteger(value) || value < min || value > max)
      throw Error(
        key === 'rounds' ? 'Keep at least ' + minRounds + ' rounds.' : 'Check your interval lengths.',
      )
  }
  if (![0, 2, 3, 4, 5].includes(prefs.every)) throw Error('Choose a valid long break frequency.')
  if (prefs.every && prefs.rounds > prefs.every && prefs.longRest <= prefs.rest)
    throw Error('Make the long break longer than the short break.')
  if (t.phase === 'waiting') return { prefs, timer: t }
  if (!['focus', 'break'].includes(t.phase)) throw Error('Session ended. Open a new plan.')
  const before = ms(s, t.phase, t.round),
    after = ms(prefs, t.phase, t.round)
  const remaining = (t.paused ? t.left : t.end - now) + after - (t.phaseMs ?? before)
  const timer = before === after ? t : resize(t, s, now, remaining)
  return { prefs, timer }
}

// Include revised durations without rewriting the originally completed rounds.
export function goalMs(s, t, kind = 'focus') {
  const past = t.log || []
  let total = 0
  for (let round = 1; round <= s.rounds - Number(kind === 'break'); round++) {
    const prior = past.find((x) => x.round === round && x.phase === kind)
    total +=
      prior?.planned ??
      (round === t.round && kind === t.phase ? t.phaseMs : undefined) ??
      ms(s, kind, round)
  }
  return total
}
