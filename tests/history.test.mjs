import test from 'node:test'
import assert from 'node:assert/strict'
import { defaults, start, control, advance, progress } from '../core.mjs'
import { timerId } from '../focus.mjs'
import { editPlan, adjustInterval, goalMs } from '../intervals.mjs'
import {
  dayKey,
  recordFor,
  archive,
  summarize,
  rangeFor,
  shiftDate,
  csvFor,
  duration,
} from '../history.mjs'

const m = 60000,
  base = +new Date(2026, 4, 2, 10),
  day = dayKey(base)
const s = { ...defaults, work: 40, rest: 10, longRest: 20, rounds: 5 }
test('Live and reset runs count only elapsed study, pause and break time', () => {
  let t = start(s, base)
  t = control(t, s, base + 6 * m, 'toggle')
  t = control(t, s, base + 9 * m, 'toggle')
  t = control(t, s, base + 10 * m, 'skip')
  const record = recordFor(t, s, base + 12 * m)
  const ledger = archive(undefined, record)
  assert.equal(archive(ledger, record), ledger)
  const report = summarize(ledger, record, 'day', day)
  assert.deepEqual(report.total, {
    focus: 7 * m,
    paused: 3 * m,
    break: 2 * m,
    breaks: 1,
    sessions: 1,
    rounds: 0,
  })
  assert.equal(report.entries.length, 1)
  assert.match(csvFor(report), /2026-05-02,420,1,0,1,120,180/)
  assert.equal(recordFor(start(s, base), s, base), null)
  assert.equal(duration(65 * m), '1h 05m')
})
test('Local midnight splits focus, rest and active pause windows without duplicate session counts', () => {
  const at = +new Date(2026, 4, 2, 23, 55)
  let t = control(start(s, at), s, at + 3 * m, 'toggle')
  t = control(t, s, at + 7 * m, 'toggle')
  const record = recordFor(t, s, at + 10 * m)
  assert.deepEqual(
    Object.values(record.days).map((r) => [r.focus, r.paused, r.sessions]),
    [
      [3 * m, 2 * m, 1],
      [3 * m, 2 * m, 0],
    ],
  )
  const late = control(start(s, at), s, at + 2 * m, 'skip')
  const after = recordFor(late, s, at + 8 * m)
  assert.deepEqual(
    Object.values(after.days).map((r) => [r.break, r.breaks]),
    [
      [3 * m, 1],
      [3 * m, 0],
    ],
  )
  assert.equal(summarize({}, after, 'all', day).total.break, 6 * m)
})
test('Scheduled waits, immediate skips, cutoff and confirmed elapsed time', () => {
  const scheduled = start(s, base, '10:15', '11:02')
  assert.equal(recordFor(scheduled, s, base + 4 * m), null)
  const report = summarize({}, recordFor(scheduled, s, base + 240 * m), 'day', day)
  assert.deepEqual(report.total, {
    focus: 40 * m,
    break: 7 * m,
    paused: 0,
    breaks: 1,
    sessions: 1,
    rounds: 1,
  })
  const done = advance(start(s, base), s, base + 300 * m)
  const after = recordFor(done, s, base + 600 * m)
  assert.equal(after.end, base + 250 * m)
  assert.equal(after.days[day].rounds, 5)
  assert.equal(after.days[day].breaks, 4)
})
test('Date ranges respect February and year boundaries', () => {
  assert.deepEqual(rangeFor('week', '2027-01-01'), { from: '2026-12-28', to: '2027-01-03' })
  assert.deepEqual(rangeFor('month', '2024-02-14'), { from: '2024-02-01', to: '2024-02-29' })
  assert.equal(shiftDate('month', '2026-03-31', -1), '2026-02-01')
  assert.equal(shiftDate('week', '2026-12-26', 1), '2027-01-02')
  assert.throws(() => rangeFor('day', '2026-02-29'))
})
test('Edit in-progress focus, exact remaining minutes, plus and minus preserve elapsed work', () => {
  const t = start(s, base),
    now = base + 12 * m
  const { timer, prefs } = editPlan(t, s, now, timerId(t), { work: 30 })
  assert.equal(timer.end - now, 18 * m)
  let next = adjustInterval(timer, prefs, now, timerId(timer), { minutes: 4 })
  assert.equal(progress(next, prefs, now).focus, 12 * m)
  assert.equal(goalMs(prefs, next), 136 * m)
  next = adjustInterval(next, prefs, now, timerId(next), { delta: 1 })
  next = adjustInterval(next, prefs, now, timerId(next), { delta: -1 })
  const rest = advance(next, prefs, now + 4 * m)
  assert.equal(rest.end, now + 14 * m)
  assert.equal(rest.phaseMs, undefined)
  assert.equal(rest.log[0].used, 16 * m)
  assert.equal(goalMs(prefs, rest), 136 * m)
  assert.throws(() => editPlan(t, s, now, timerId(t), { work: 10 }), /elapsed/)
  assert.throws(() => adjustInterval(t, s, now, timerId(rest), { delta: -1 }), /changed/)
  assert.throws(() => adjustInterval(t, s, now, timerId(t), { minutes: 0 }))
})
test('Paused break can change length, cadence, next intervals and rounds. Old rounds stay intact', () => {
  let t = advance(start(s, base), s, base + 40 * m)
  t = control(t, s, base + 42 * m, 'toggle')
  const now = base + 47 * m
  const { timer, prefs } = editPlan(t, s, now, timerId(t), {
    work: 25,
    rest: 7,
    longRest: 16,
    every: 2,
    rounds: 3,
  })
  assert.equal(timer.left, 5 * m)
  assert.ok(timer.paused)
  assert.equal(goalMs(prefs, timer), 90 * m)
  const adjusted = adjustInterval(timer, prefs, now, timerId(timer), { minutes: 3 })
  const next = advance(control(adjusted, prefs, now, 'toggle'), prefs, now + 28 * m)
  assert.equal(next.end, now + 44 * m)
  assert.equal(next.phase, 'break')
  assert.equal(progress(next, prefs, now + 28 * m).paused, 5 * m)
  assert.equal(progress(next, prefs, now + 28 * m).break, 5 * m)
  assert.equal(next.log[0].used, 40 * m)
  assert.throws(() => editPlan(t, s, now, timerId(t), { rounds: 1 }))
  assert.throws(() => editPlan(t, s, now, timerId(t), { longRest: 1 }))
  assert.throws(() => adjustInterval(t, s, now, timerId(t), { minutes: 91 }))
})
test('Scheduled plan edits retain its alarm and later edits respect the cutoff', () => {
  const t = start(s, base, '10:15', '10:42')
  const { timer, prefs } = editPlan(t, s, base, timerId(t), { work: 25 })
  assert.equal(timer.end, base + 15 * m)
  const active = advance(timer, prefs, base + 16 * m)
  assert.equal(active.end, base + 40 * m)
  assert.throws(
    () => adjustInterval(active, prefs, base + 16 * m, timerId(active), { minutes: 30 }),
    /stop/,
  )
})
