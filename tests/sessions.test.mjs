import test from 'node:test'
import assert from 'node:assert/strict'
import { defaults, advance, control, cue, durationPreset, start, timeline } from '../core.mjs'
import { fitGoal, totals, plannerBody, localSuggestion, parsePlan } from '../planner.mjs'
const min = 60000,
  now = Date.now()
for (const hours of [3, 6]) {
  for (const mode of ['total', 'focus', 'continuous']) {
    test(hours + ' hours · ' + mode + ' respects its goal, long breaks and final stop', () => {
      const plan = { ...defaults, ...durationPreset(hours * 60, mode) }
      const { total, focus, events } = totals(plan)
      if (mode === 'total') assert.equal(total, hours * 60)
      else assert.equal(focus, hours * 60)
      if (mode === 'continuous') assert.equal(events.length, 1)
      else
        assert.deepEqual(
          events.slice(0, 6).map((e) => e.minutes),
          [40, 10, 40, 10, 40, 20],
        )
      let t = start(plan, now),
        stamp = now
      for (const e of events) {
        assert.equal(e.label === 'Focus' ? 'focus' : 'break', t.phase)
        assert.equal(t.round, e.round)
        if (e.label === 'Long break') {
          assert.match(cue({ ...plan, language: 'en' }, t), /long break.*20 minutes/)
          assert.match(cue({ ...plan, language: 'hi' }, t), /20 minute ka lamba break/)
        }
        stamp += min * e.minutes
        assert.equal(stamp, t.end)
        t = advance(t, plan, stamp)
      }
      assert.equal(t.phase, 'done')
      assert.equal(stamp, now + total * min)
    })
  }
}
test('40/10 handles elapsed time, pause and skip across a long break', () => {
  const p = { ...defaults, work: 40, rest: 10, longRest: 20, rounds: 7 }
  const t = advance(start(p, now), p, now + 141 * min)
  assert.equal(t.round, 3)
  assert.equal(t.phase, 'break')
  const paused = control(t, p, now + 142 * min, 'toggle')
  assert.equal(paused.left, 18 * min)
  const skipped = control(paused, p, now + 145 * min, 'skip')
  assert.equal(skipped.paused, true)
  const next = control(skipped, p, now + 145 * min, 'resume')
  assert.equal(next.round, 4)
  assert.equal(next.end, now + 185 * min)
  assert.equal(advance(next, p, now + 304 * min).round, 6)
  assert.equal(advance(next, p, now + 305 * min).round, 7)
  assert.equal(timeline({ ...p, every: 0 }).filter((e) => e.label === 'Long break').length, 0)
})
test('Suggestions stay within goal for all supported whole-minute goals', () => {
  for (let n = 15; n <= 720; n++)
    for (const by of ['total', 'focus']) {
      const s = fitGoal(n, by, localSuggestion(22, n, 'Python'))
      const data = totals(s)
      assert.equal(data[by], n)
      assert.ok(data.events.every((x) => x.minutes > 0))
      assert.equal(data.events.at(-1).label, 'Focus')
    }
})
test('Planner rejects bad values and only sends the explicitly entered context', () => {
  assert.throws(() => fitGoal(180, 'focus', { work: 0, rest: '5', longRest: 0 }))
  const body = plannerBody({
    clock: '09:30',
    topic: 'Python',
    minutes: 180,
    countBy: 'total',
    key: 'fake',
    file: 'demo.mp3',
    name: 'private-name',
  })
  assert.match(body.input, /09:30.*180/)
  assert.match(body.input, /Python/)
  assert.doesNotMatch(JSON.stringify(body), /fake|demo.mp3|private-name/)
  assert.equal(body.store, false)
  const text = '{"work":40,"rest":10,"longRest":20}'
  assert.deepEqual(
    parsePlan({ steps: [{ type: 'model_output', content: [{ type: 'text', text }] }] }),
    JSON.parse(text),
  )
})
