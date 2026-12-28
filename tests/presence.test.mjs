import test from 'node:test'
import assert from 'node:assert/strict'
import { start, control, advance, defaults, progress } from '../core.mjs'
import { observe, displayTime, gapLimit } from '../presence.mjs'
import { recordFor, summarize, dayKey, csvFor, correctDay } from '../history.mjs'
import { contextFor, lead } from '../coach.mjs'
const m = 60000,
  at = +new Date(2026, 11, 26, 10),
  next = +new Date(2026, 11, 27, 10)
const s = { ...defaults, work: 40, rest: 10, longRest: 20, rounds: 4 }
const live = { ...start(s, at), seenAt: at + 12 * m }
test('No time or missed phase is projected by a stale display, summary or export', () => {
  assert.equal(displayTime(live, next), live.seenAt)
  const report = summarize({}, recordFor(live, s, next), 'all')
  assert.equal(report.total.focus, 12 * m)
  assert.equal(report.total.break, 0)
  assert.match(csvFor(report), /2026-12-26,720,1,0,0,0,0/)
})
test('Same session, same window: late callback, backward clock and short gaps', () => {
  assert.equal(observe(live, s, live.seenAt + gapLimit), live)
  for (const now of [live.seenAt - 1, live.seenAt + gapLimit + 1, next]) {
    const t = observe(live, s, now)
    assert.equal(t.paused, true)
    assert.equal(t.left, 28 * m)
    assert.equal(progress(t, s, now).paused, 0)
  }
})
test('An abrupt restart uses the last completed checkpoint, even after a short absence', () => {
  const t = observe(live, s, live.seenAt + 4000, { sameSession: false })
  assert.equal(t.left, 28 * m)
  assert.equal(t.awayAt, live.seenAt)
  assert.equal(observe(t, s, next), t)
  const resumed = { ...control(t, s, next, 'resume'), seenAt: next }
  assert.equal(resumed.end, next + 28 * m)
  const partial = recordFor(resumed, s, next + m)
  assert.equal(partial.days[dayKey(at)].focus, 12 * m)
  assert.equal(partial.days[dayKey(next)].focus, m)
  assert.equal(partial.days[dayKey(next)].sessions, 0)
  assert.equal(partial.days[dayKey(next)].paused, 0)
})
test('Final window close includes a verified partial minute and handles the exact break boundary', () => {
  const t = observe(live, s, live.seenAt + 12000, { closing: true, present: false })
  assert.equal(t.left, 28 * m - 12000)
  const boundary = observe({ ...live, seenAt: at + 39.5 * m }, s, at + 40 * m, {
    closing: true,
    present: false,
  })
  assert.equal(boundary.phase, 'break')
  assert.equal(boundary.paused, true)
  assert.equal(boundary.left, 10 * m)
  const summary = summarize({}, recordFor(boundary, s, next), 'all')
  assert.deepEqual(summary.total, {
    focus: 40 * m,
    break: 0,
    paused: 0,
    sessions: 1,
    breaks: 0,
    rounds: 1,
  })
})
test('Manual pause, two shutdowns and a skip preserve local dates without counting offline time', () => {
  let t = control(live, s, at + 12 * m, 'pause')
  t = observe(t, s, at + 13 * m, { closing: true, present: false })
  assert.equal(progress(t, s, next).paused, m)
  t = { ...control(t, s, next, 'resume'), seenAt: next }
  t = observe(t, s, next + 30000, { closing: true, present: false })
  const late = next + 5 * m
  t = { ...control(t, s, late, 'skip'), seenAt: late }
  assert.ok(t.paused)
  assert.equal(t.phase, 'break')
  const unpaused = { ...control(t, s, late + 10000, 'resume'), seenAt: late + 10000 }
  const row = recordFor(unpaused, s, late + 30000)
  const yesterday = row.days[dayKey(at)],
    today = row.days[dayKey(next)]
  assert.deepEqual([yesterday.focus, yesterday.paused], [12 * m, m])
  assert.deepEqual([today.focus, today.break, today.paused], [30000, 20000, 10000])
  assert.equal(row.end, late + 30000)
})
test('A missed schedule cannot turn into a run. An offline cutoff keeps only verified work', () => {
  const waiting = { ...start(s, at, '10:45'), seenAt: at }
  const missed = observe(waiting, s, next, { sameSession: false })
  assert.equal(missed.phase, 'idle')
  assert.equal(recordFor(missed, s, next), null)
  assert.equal(observe(waiting, s, at + m, { closing: true }).phase, 'idle')
  const cut = observe({ ...live, stop: at + 35 * m }, s, next)
  assert.ok(cut.timedOut)
  assert.equal(progress(cut, s, next).focus, 12 * m)
  assert.equal(progress(cut, s, next).paused, 0)
})
test('Upgrade from 1.4 retains booked rounds and the last known resume without guessing', () => {
  const b = advance(start(s, at), s, at + 40 * m)
  const remainder = observe(b, s, next, { sameSession: false })
  assert.equal(remainder.left, 10 * m)
  assert.equal(progress(remainder, s, next).focus, 40 * m)
  const p = control(start(s, at), s, at + 7 * m, 'pause')
  const resumed = control(p, s, at + 8 * m, 'resume')
  const saved = observe(resumed, s, next, { sameSession: false })
  assert.equal(saved.left, 33 * m)
  assert.equal(progress(saved, s, next).paused, m)
})
test('No unexpected start on expired toggle or stale pause. A zero-length skipped break has no ordinal', () => {
  const t = start(s, at)
  assert.equal(control(t, s, next, 'toggle').phase, 'done')
  assert.equal(control({ phase: 'idle' }, s, at, 'pause').phase, 'idle')
  const skipped = control(advance(t, s, at + 40 * m), s, at + 40 * m, 'skip')
  const second = advance(skipped, s, at + 80 * m)
  const ctx = contextFor(s, second, at + 80 * m)
  assert.equal(ctx.breakNumber, 1)
  assert.match(lead(s, second, ctx), /pehla break/)
})
test('Correcting inflated time is reversible. Unrelated records and original precision are preserved', () => {
  const old = recordFor(start(s, at), s, next)
  const other = recordFor(start(s, next), s, next + 15432)
  const ledger = { [at]: old, [next]: other }
  const data = {
    start: at,
    date: dayKey(at),
    version: 0,
    values: { focus: 40 * m, break: 0, paused: 0, breaks: 0, rounds: 1 },
  }
  const fixed = correctDay(ledger, data)
  assert.equal(summarize(fixed, old, 'day', dayKey(at)).total.focus, 40 * m)
  assert.equal(fixed[next], other)
  assert.equal(old.days[data.date].focus, 160 * m)
  assert.throws(() => correctDay(fixed, data), /changed/)
  assert.throws(() => correctDay(ledger, { ...data, values: { ...data.values, breaks: 1 } }))
  const restored = correctDay(fixed, { ...data, version: 1, restore: true })
  assert.deepEqual(restored[at].days, old.days)
})
