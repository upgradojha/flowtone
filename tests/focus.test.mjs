import test from 'node:test'
import assert from 'node:assert/strict'
import { autoFocus, bedText, bedValue, sessionView, initialPrefs, timerId } from '../focus.mjs'
import { idle, start, control, advance } from '../core.mjs'
import { totals } from '../planner.mjs'
import { themes, applyTheme } from '../themes.mjs'
const one = 60000,
  now = +new Date(2026, 11, 27, 23, 45)
test('A single minute goal always gives exact study time, no tiny trailing interval or trailing break', () => {
  for (let minutes = 1; minutes <= 720; minutes++) {
    const p = autoFocus(minutes),
      sum = totals(p)
    assert.equal(sum.focus, minutes)
    assert.ok(p.rounds <= 16)
    assert.equal(sum.events.at(-1).label, 'Focus')
    if (p.rounds > 1) assert.ok(sum.events.at(-1).minutes >= 15)
    const intervals = sum.events.filter((e) => e.label !== 'Focus')
    assert.ok(
      intervals.every(
        (entry, i) => entry.label === ((i + 1) % 3 === 0 ? 'Long break' : 'Short break'),
      ),
    )
  }
  for (const n of [-1, 0, 1.5, 721, NaN, Infinity]) assert.throws(() => autoFocus(n))
  assert.deepEqual(
    totals(autoFocus(120)).events.map((e) => e.minutes),
    [40, 10, 40, 10, 40],
  )
  assert.equal(totals(autoFocus(180)).focus, 180)
  assert.equal(totals(autoFocus(360)).focus, 360)
  assert.equal(initialPrefs().work, 40)
})
test('Bedtime crosses midnight once and remains due while a timer pauses or resets', () => {
  const at = bedValue('00:15', now)
  assert.equal(at - now, 30 * one)
  assert.equal(bedText(at, now), '30m to bed')
  assert.equal(bedText(at, now + 30 * one), 'Bedtime reached')
  assert.equal(bedText(at, now + 32 * one), 'Bedtime reached')
  assert.equal(bedText(bedValue('', now), now), 'Set bedtime')
  for (const x of ['24:60', '-1:00', '3:14', '23:81']) assert.throws(() => bedValue(x, now))
  const s = { ...initialPrefs(), bedAt: at }
  assert.ok(sessionView(s, idle(), now).bedWarning)
  const t = control(start(s, now), s, now + 4 * one, 'toggle')
  const view = sessionView(s, t, now + 10 * one)
  assert.equal(view.left, 36 * one)
  assert.equal(view.end, 0)
  assert.equal(view.action, 'Resume')
  assert.equal(bedText(view.bedAt, now + 10 * one), '20m to bed')
  assert.equal(sessionView(s, control(t, s, now + 11 * one, 'reset')).bedAt, at)
})
test('Same clock and action model applies to mini and studio, including the cutoff', () => {
  const s = { ...initialPrefs(), ...autoFocus(120) }
  const t = start(s, now)
  const previous = timerId(t)
  const b = advance(t, s, t.end)
  assert.notEqual(timerId(b), previous)
  assert.equal(sessionView(s, b, t.end).phase, 'Short break')
  assert.equal(sessionView(s, b, t.end).note, 'Next · 40 min focus')
  const cut = { ...t, stop: now + 10000 }
  assert.equal(sessionView(s, cut, now).end, cut.stop)
  assert.equal(sessionView(s, advance(cut, s, cut.stop), cut.stop).action, 'Start again')
})
test('Themes change six visual tokens independently of playback and timers', () => {
  const colors = {}
  for (const key of Object.keys(themes)) {
    const node = { style: { setProperty: (k, v) => (colors[k] = v) } }
    applyTheme(node, key)
    assert.equal(colors['--accent'], themes[key][2])
    assert.equal(Object.keys(colors).length, 6)
  }
  assert.equal(new Set(Object.values(themes).map((x) => x[0])).size, 5)
})
