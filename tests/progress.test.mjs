import assert from 'node:assert/strict'
import test from 'node:test'
import { advance, control, progress, start, defaults, durationPreset } from '../core.mjs'
import { contextFor, lead, localCue, coachBody, coachLine } from '../coach.mjs'
import { operatePlayer } from '../media.mjs'
const m = 60000
const at = (n) => 1_800_000_000_000 + n * m
const s = { ...defaults, ...durationPreset(180), topics: 'Python, SQL, Graphs', language: 'hi' }
test('Time spent before skips is preserved. Pauses are separate and reset clears the log', () => {
  let t = start(s, at(0))
  t = control(t, s, at(7), 'toggle')
  assert.equal(progress(t, s, at(10)).focus, 7 * m)
  assert.equal(progress(t, s, at(10)).paused, 3 * m)
  t = control(t, s, at(10), 'toggle')
  t = control(t, s, at(15), 'skip')
  assert.equal(t.phase, 'break')
  t = control(t, s, at(18), 'skip')
  assert.equal(t.phase, 'focus')
  const stats = progress(t, s, at(19))
  assert.deepEqual(stats, {
    focus: 13 * m,
    paused: 3 * m,
    break: 3 * m,
    pauses: 1,
    breaksTaken: 1,
    roundsDone: 0,
    skips: 2,
  })
  const ctx = contextFor(s, t, at(19))
  assert.equal(ctx.history[0].seconds, 720)
  assert.equal(ctx.history[0].plannedSeconds, 2400)
  assert.equal(ctx.history[0].pausedSeconds, 180)
  assert.equal(ctx.history[1].seconds, 180)
  assert.equal(ctx.studySecondsLeft, 127 * 60)
  assert.equal(ctx.subject, 'SQL')
  t = control(t, s, at(20), 'reset')
  assert.equal(progress(t, s, at(20)).focus, 0)
  assert.equal(t.log, undefined)
})
test('Long break knows its ordinal, progress, goal, remaining time and next subject', () => {
  const t = advance(start(s, at(0)), s, at(140))
  const ctx = contextFor(s, t, at(140))
  assert.equal(ctx.longBreak, true)
  assert.equal(ctx.breakNumber, 3)
  assert.equal(ctx.studySeconds, 120 * 60)
  assert.equal(ctx.breakSeconds, 20 * 60)
  assert.equal(ctx.remainingPhaseSeconds, 1200)
  assert.equal(ctx.targetStudyMinutes, 140)
  assert.equal(ctx.targetSessionMinutes, 180)
  assert.equal(ctx.nextTopic, 'Python')
  assert.equal(ctx.history.length, 5)
  assert.equal(ctx.breaksTaken, 2)
  assert.equal(ctx.completedRounds, 3)
  assert.match(localCue(s, t, ctx, 0), /Prashant.*teesra break.*120 minute.*20 minute.*bahar/)
  const late = contextFor(s, t, at(148))
  assert.match(lead(s, t, late), /12 minute ka lamba/)
  const intro = lead(s, t, ctx)
  const body = coachBody(ctx, intro, 'Last reminder')
  assert.equal(body.store, false)
  assert.match(body.input, /Last reminder/)
  assert.match(body.input, /Python, SQL, Graphs/)
  assert.doesNotMatch(body.input, /voiceVolume|apiKey|mix|savedMixes/)
  const finish = advance(t, s, at(200))
  assert.equal(finish.phase, 'done')
  assert.deepEqual(progress(finish, s, at(230)), {
    focus: 140 * m,
    break: 40 * m,
    paused: 0,
    pauses: 0,
    breaksTaken: 3,
    roundsDone: 4,
    skips: 0,
  })
  assert.equal(advance(finish, s, at(231)), finish)
  assert.equal(finish.log.length, 7)
})
test('Cutoff during a pause stops both counters. Waiting adds no minutes', () => {
  const pending = { ...start(s, at(0)), phase: 'waiting', end: at(60), stop: at(80) }
  assert.equal(progress(pending, s, at(10)).focus, 0)
  const paused = control(pending, s, at(72), 'toggle')
  const done = advance(paused, s, at(100))
  assert.equal(done.timedOut, true)
  assert.equal(progress(done, s, at(110)).focus, 12 * m)
  assert.equal(progress(done, s, at(110)).paused, 8 * m)
  assert.equal(done.log.length, 1)
  assert.equal(done.log[0].reason, 'cutoff')
})
test('Coaching accepts a short text response, never links, tags or invented digits', () => {
  const result = (line) => ({ output_text: JSON.stringify({ line }) })
  assert.equal(coachLine(result('  Walk slowly.  ')), 'Walk slowly.')
  for (const line of ['Go for 25 minutes.', '<audio>', 'https://bad.example', '', 'a'.repeat(250)])
    assert.throws(() => coachLine(result(line)))
})
test('Connected player can toggle audible media, avoid muted previews and handle missing controls', async () => {
  const clicked = []
  let playing = true
  const media = {
    currentSrc: 'local',
    get paused() {
      return !playing
    },
    pause() {
      playing = false
    },
    async play() {
      playing = true
    },
  }
  globalThis.location = { hostname: 'player.test' }
  globalThis.document = {
    querySelector: () => null,
    querySelectorAll: () => [{ muted: true, currentSrc: 'preview', paused: false }, media],
  }
  try {
    assert.equal(await operatePlayer('play'), true)
    assert.equal(playing, false)
    media.currentTime = 5
    document.querySelectorAll = () => [media]
    assert.equal(await operatePlayer('play'), true)
    assert.equal(playing, true)
    assert.equal(await operatePlayer('next'), false)
    for (const [host, selector] of [
      ['open.spotify.com', 'control-button-skip-forward'],
      ['music.youtube.com', 'ytmusic-player-bar'],
      ['www.youtube.com', 'ytp-next-button'],
    ]) {
      location.hostname = host
      document.querySelector = (q) =>
        q.includes(selector)
          ? {
              click() {
                clicked.push(host)
              },
              getAttribute() {
                return null
              },
            }
          : null
      assert.equal(await operatePlayer('next'), true)
    }
    assert.equal(clicked.length, 3)
  } finally {
    delete globalThis.location
    delete globalThis.document
  }
})
