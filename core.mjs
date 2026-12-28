export const flat = {
  vocal: 100,
  backing: 100,
  body: 0,
  clarity: 0,
  air: 0,
  bass: 0,
  mids: 0,
  highs: 0,
  width: 100,
  pulse: 0,
  speed: 4,
  space: 0,
  shape: 'sine',
}
export const defaults = {
  name: 'Prashant',
  separation: 'ai',
  cleanup: 60,
  autoLevel: true,
  fillGaps: false,
  topics: '',
  work: 25,
  rest: 5,
  rounds: 4,
  longRest: 15,
  every: 3,
  block: 0,
  countBy: 'total',
  lastWork: 0,
  breakMode: 'lower',
  voice: 'device',
  contextCoach: true,
  speaker: 'Charon',
  language: 'hi',
  voiceVolume: 85,
  model: 'gemini-3.8-flash-tts',
  style: 'Warm and calm. Speak like a teacher at an easy pace, with a gentle pause after the name.',
  mix: { ...flat },
  saved: [],
  master: 80,
  sceneVolume: 35,
  wave: 'Tides',
}
export const presets = {
  Original: { ...flat },
  Instrumental: { ...flat, vocal: 0 },
  Vocals: { ...flat, backing: 0 },
  'Deep focus': { ...flat, vocal: 12, bass: 2, mids: -2, highs: -4, space: 18, pulse: 16, speed: 3 },
}
export const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x))
export const idle = () => ({ phase: 'idle', round: 1, end: 0, left: 0, stop: 0, paused: false })
export const longBreak = (s, round) => Boolean(s.every && round % s.every === 0)
export const breakMins = (s, round) => (longBreak(s, round) ? s.longRest : s.rest)
export const focusMins = (s, round) => (round === s.rounds && s.lastWork ? s.lastWork : s.work)
export const ms = (s, phase, round = 1) =>
  60000 * (phase === 'break' ? breakMins(s, round) : focusMins(s, round))
export function durationPreset(block, countBy = 'total') {
  if (![180, 360].includes(block)) throw Error('Choose a three or six hour plan.')
  const fixed = { work: 40, rest: 10, longRest: 20, every: 3, block, countBy, lastWork: 0 }
  if (countBy === 'continuous') return { ...fixed, rounds: 1, work: block }
  // Finish on a focus interval. Only the last work period may be shortened.
  let left = block,
    rounds = 1
  while (left > fixed.work) {
    left -= fixed.work
    if (countBy === 'total') left -= breakMins(fixed, rounds)
    rounds++
  }
  return { ...fixed, rounds, lastWork: left === fixed.work ? 0 : left }
}
export function timeline(s) {
  const events = []
  for (let round = 1; round <= Math.min(16, s.rounds); round++) {
    events.push({ round, label: 'Focus', minutes: focusMins(s, round) })
    if (round < s.rounds)
      events.push({
        round,
        label: longBreak(s, round) ? 'Long break' : 'Short break',
        minutes: breakMins(s, round),
      })
  }
  return events
}
export function formatMinutes(minutes) {
  const h = Math.floor(minutes / 60),
    m = minutes % 60
  return [h ? h + 'h' : '', m ? m + 'm' : ''].filter(Boolean).join(' ') || '0m'
}
export function topic(s, round) {
  const all = s.topics
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean)
  return all[(round - 1) % all.length] || (s.language === 'hi' ? 'apni padhai' : 'your study plan')
}
export function nextClock(hm, after) {
  if (!hm) return 0
  const [h, m] = hm.split(':').map(Number)
  const d = new Date(after)
  d.setHours(h, m, 0, 0)
  if (+d <= after) d.setDate(d.getDate() + 1)
  return +d
}
export function start(s, now, from = '', until = '') {
  const at = nextClock(from, now)
  return {
    ...idle(),
    phase: at ? 'waiting' : 'focus',
    sessionStart: at || now,
    log: [],
    end: at || now + ms(s, 'focus'),
    stop: nextClock(until, at || now),
  }
}
// Each completed phase is booked once. A pause freezes remaining time.
// This records the timer, never estimates attention from browsing activity.
function elapsed(t, s, at, reason) {
  const planned = t.phaseMs ?? ms(s, t.phase, t.round)
  const left = t.paused ? t.left : Math.max(0, t.end - at)
  const pausedMs =
    (t.pausedMs || 0) + (t.paused && t.pauseAt != null ? Math.max(0, at - t.pauseAt) : 0)
  return {
    round: t.round,
    phase: t.phase,
    long: t.phase === 'break' && longBreak(s, t.round),
    planned,
    used: clamp(planned - left, 0, planned),
    pausedMs,
    pauseWindows:
      t.paused && t.pauseAt != null
        ? [...(t.pauseWindows || []), [t.pauseAt, at]]
        : t.pauseWindows || [],
    awayWindows:
      t.awayAt != null && reason === 'skip'
        ? [...(t.awayWindows || []), [t.awayAt, at]]
        : t.awayWindows || [],
    pauses: t.pauses || 0,
    reason,
  }
}
export function booked(t, s, at, reason = 'live') {
  const log = t.log || []
  return ['break', 'focus'].includes(t.phase) ? [...log, elapsed(t, s, at, reason)] : log
}
export function progress(t, s, at = Date.now()) {
  const entries = booked(t, s, at, 'live')
  const summary = {
    focus: 0,
    break: 0,
    paused: 0,
    pauses: 0,
    skips: 0,
    breaksTaken: 0,
    roundsDone: 0,
  }
  for (const entry of entries) {
    summary[entry.phase] += entry.used
    summary.paused += entry.pausedMs
    summary.pauses += entry.pauses
    summary.skips += Number(entry.reason === 'skip')
    if (entry.phase === 'break' && entry.used > 0) summary.breaksTaken++
    if (entry.phase === 'focus' && entry.reason === 'complete') summary.roundsDone++
  }
  return summary
}
function finished(t, log, timedOut = false) {
  return { ...idle(), phase: 'done', round: t.round, sessionStart: t.sessionStart, log, timedOut }
}
function step(t, s, at, reason = 'complete') {
  const leaving = t.phase === 'focus'
  const log = booked(t, s, at, reason)
  if (leaving && t.round >= s.rounds) return finished(t, log)
  const phase = leaving ? 'break' : 'focus'
  const round = t.round + Number(t.phase === 'break')
  return {
    ...t,
    sessionStart: t.phase === 'waiting' ? at : t.sessionStart,
    phase,
    round,
    log,
    left: 0,
    paused: false,
    phaseMs: undefined,
    awayAt: null,
    awayReason: '',
    awayWindows: [],
    pauseAt: 0,
    pauseWindows: [],
    pausedMs: 0,
    pauses: 0,
    end: at + ms(s, phase, round),
  }
}
export function deadline(t) {
  if (['idle', 'done'].includes(t.phase)) return 0
  return t.paused ? t.stop : Math.min(t.end, t.stop || Infinity)
}
export function advance(t, s, now) {
  // Only advance through time confirmed by the worker's browser-presence check.
  while (deadline(t) && deadline(t) <= now) {
    if (t.stop && (t.paused || t.stop <= t.end))
      return finished(t, booked(t, s, t.stop, 'cutoff'), true)
    t = step(t, s, t.end)
  }
  return t
}
export function control(t, s, now, cmd) {
  if (cmd === 'reset') return idle()
  const moved = advance(t, s, now)
  if (moved !== t && moved.phase === 'done') return moved
  t = moved
  if (['idle', 'done'].includes(t.phase)) return ['start', 'toggle'].includes(cmd) ? start(s, now) : t
  if (t.phase === 'waiting') return ['toggle', 'start'].includes(cmd) ? step(t, s, now, 'start') : t
  if (cmd === 'skip') {
    const next = step(t, s, now, 'skip')
    if (!t.paused || next.phase === 'done') return next
    return { ...next, paused: true, left: next.end - now, pauseAt: now }
  }
  if (cmd === 'start' || (cmd === 'pause' && t.paused) || (cmd === 'resume' && !t.paused)) return t
  if (!['toggle', 'pause', 'resume'].includes(cmd)) return t
  if (!t.paused)
    return { ...t, paused: true, left: t.end - now, pauseAt: now, pauses: (t.pauses || 0) + 1 }
  const manual = t.pauseAt != null && t.awayAt == null
  return {
    ...t,
    paused: false,
    end: now + t.left,
    left: 0,
    pauseAt: 0,
    pauseWindows: manual ? [...(t.pauseWindows || []), [t.pauseAt, now]] : t.pauseWindows || [],
    pausedMs: (t.pausedMs || 0) + (manual ? Math.max(0, now - t.pauseAt) : 0),
    awayWindows: t.awayAt != null ? [...(t.awayWindows || []), [t.awayAt, now]] : t.awayWindows || [],
    awayAt: null,
    awayReason: '',
  }
}
export function clock(n) {
  const sec = Math.max(0, Math.ceil(n / 1000))
  return [Math.floor(sec / 60), sec % 60].map((x) => String(x).padStart(2, '0')).join(':')
}
export function cue(s, t, index = 0) {
  const name = s.name.trim() || (s.language === 'hi' ? 'Dost' : 'Hey')
  const subject = topic(s, t.round),
    next = topic(s, t.round + 1)
  const work = focusMins(s, t.round)
  const rest = breakMins(s, t.round)
  if (t.phase === 'break' && longBreak(s, t.round)) {
    if (s.language === 'hi')
      return index % 2
        ? `${name}, ab ${rest} minute ka lamba break hai. Thoda walk kar lo. Phir ${next} shuru karenge.`
        : `${name}, ${subject} ka round khatam hua. Ab ${rest} minute ka lamba break lo aur screen se door raho.`
    return index % 2
      ? `${name}, time for your long break. Take ${rest} minutes away from the screen. We'll return to ${next} after that.`
      : `${name}, that wraps up this round of ${subject}. Enjoy a long break for ${rest} minutes. Get up and stretch.`
  }
  const unit = (n) => (n === 1 ? 'minute' : 'minutes')
  const en = {
    focus: [
      `${name}, let's spend the next ${work} ${unit(work)} on ${subject}. Start with one small question.`,
      `Ready, ${name}? Back to ${subject}. Settle in and take it one step at a time.`,
      `${name}, it's time for ${subject}. Work through one example, then explain it in your own words.`,
    ],
    break: [
      `${name}, your work on ${subject} is over for now. Take a ${rest} minute break. Stretch and rest your eyes.`,
      `Time for a break, ${name}. Leave ${subject} here. We'll pick up ${next} in ${rest} ${unit(rest)}.`,
      `Well done, ${name}. Close your notes on ${subject} and grab some water. You've got ${rest} ${unit(rest)}.`,
    ],
    done: [
      `${name}, your session is over. You can put ${subject} aside and take a longer break.`,
      `That's it for today, ${name}. Nice work on ${subject}. Take some time for yourself.`,
    ],
  }
  const hi = {
    focus: [
      `${name}, chalo ${subject} shuru karte hain. Agle ${work} minute, sirf ek sawaal pe dhyaan do.`,
      `${name}, ab ${subject} par wapas aate hain. Aaram se ek step se shuru karo.`,
      `${name}, ab ${subject} ka ek example lo, aur usko apne shabdon mein samjhao.`,
    ],
    break: [
      `${name}, abhi ke liye ${subject} ka kaam ho gaya. ${rest} minute ka break lo. Thoda chal ke aao.`,
      `Break ka time hai, ${name}. Abhi ${subject} yahin chhodo. ${rest} minute baad ${next} karenge.`,
      `Bahut achha, ${name}. ${subject} ke notes band karo. Paani pee lo, ${rest} minute ka break hai.`,
    ],
    done: [
      `${name}, aaj ka session khatam. ${subject} ka kaam ho gaya. Ab aaram karo.`,
      `Ho gaya, ${name}. ${subject} ka session poora hua. Ab ek lamba break lete hain.`,
    ],
  }
  const lines = (s.language === 'hi' ? hi : en)[t.phase]
  return lines?.[index % lines.length] || ''
}
export function speechBody(s, text) {
  return {
    model: s.model,
    store: false,
    input: [
      {
        type: 'user_input',
        content: [{ type: 'text', text, annotations: [{ type: 'speech_metadata', style: s.style }] }],
      },
    ],
    response_format: { type: 'audio' },
    generation_config: { speech_config: [{ voice: s.speaker }] },
  }
}
export function speechData(json) {
  return (
    json.steps
      ?.filter((x) => x.type === 'model_output')
      .flatMap((x) => x.content || [])
      .filter((x) => x.type === 'audio')
      .at(-1)?.data || json.output_audio?.data
  )
}
