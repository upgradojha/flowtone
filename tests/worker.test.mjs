// A fake Chrome API exercises service worker routing without a real tab or Gemini credentials.
import test from 'node:test'
import assert from 'node:assert/strict'
import { setTimeout as wait } from 'node:timers/promises'
function event() {
  let fn
  return {
    addListener(f) {
      fn = f
    },
    emit(...args) {
      return fn(...args)
    },
  }
}
function storage() {
  const values = {}
  return {
    values,
    async get(keys) {
      return Object.fromEntries([keys].flat().map((k) => [k, structuredClone(values[k])]))
    },
    async set(obj) {
      Object.assign(values, structuredClone(obj))
    },
    async remove(k) {
      delete values[k]
    },
    setAccessLevel() {},
  }
}
const local = storage(),
  session = storage(),
  cache = new Map(),
  calls = [],
  device = []
const scheduled = new Map()
let opened = [{ id: 5 }],
  activeTab
let audio = false,
  active = {},
  status = 200,
  requests = 0,
  alarm,
  studio
globalThis.caches = {
  open: async () => ({
    match: async (k) => cache.get(k)?.clone(),
    keys: async () => [...cache.keys()],
    put: async (k, v) => cache.set(k, v),
    delete: async (k) => cache.delete(k),
  }),
  delete: async () => cache.clear(),
}
globalThis.fetch = async (url, opts) => {
  requests++
  assert.equal(url, 'https://generativelanguage.googleapis.com/v1beta/interactions')
  assert.equal(opts.headers['x-goog-api-key'], 'sample-only')
  assert.doesNotMatch(opts.body, /sample-only|example\.org/)
  return Response.json(
    { steps: [{ type: 'model_output', content: [{ type: 'audio', data: 'example' }] }] },
    { status },
  )
}
globalThis.chrome = {
  runtime: {
    id: 'test',
    getURL: (p) => 'chrome-extension://test/' + p,
    onStartup: event(),
    onInstalled: event(),
    onMessage: event(),
    getContexts: async (opts) =>
      opts.contextTypes[0] === 'TAB' ? (studio ? [studio] : []) : audio ? [{}] : [],
    sendMessage: async (m) => {
      calls.push(m)
      assert.equal(m.to, 'engine')
      if (m.type === 'attach') {
        const item = { tabId: m.tabId, title: m.title }
        active = { ...item, sources: [...(active.sources || []), item] }
      }
      if (m.type === 'detach') {
        const sources = m.tabId ? active.sources.filter((x) => x.tabId !== m.tabId) : []
        active = { ...sources.at(-1), sources }
      }
      return active
    },
  },
  storage: { local, session },
  windows: { getAll: async () => opened, onRemoved: event() },
  alarms: {
    get: async (name) => scheduled.get(name),
    onAlarm: event(),
    create: async (name, o) => {
      scheduled.set(name, o)
      if (name === 'phase') alarm = o.when
    },
    clear: async (name) => {
      scheduled.delete(name)
      if (name === 'phase') alarm = 0
    },
  },
  tabs: {
    query: async () => [activeTab],
    onRemoved: event(),
    onUpdated: event(),
    create: async ({ url, windowId }) => {
      studio = { tabId: 12, documentUrl: url, windowId }
    },
    update: async (id) => {
      assert.equal(id, 12)
    },
  },
  commands: { onCommand: event() },
  action: {
    onClicked: event(),
    setBadgeText: async () => {},
    setBadgeBackgroundColor: async () => {},
  },
  offscreen: {
    createDocument: async () => {
      audio = true
    },
  },
  tabCapture: { getMediaStreamId: async ({ targetTabId }) => 'test-source-' + targetTabId },
  tts: {
    stop() {},
    getVoices: async () => [{ lang: 'en-IN', voiceName: 'local', remote: false }],
    speak: async (text) => device.push(text),
  },
}
await import('../worker.js')
const send = (type, data = {}) =>
  new Promise((resolve, reject) => {
    chrome.runtime.onMessage.emit({ to: 'worker', type, ...data }, { id: 'test' }, (r) =>
      r.error ? reject(Error(r.error)) : resolve(r),
    )
  })
async function toolbar(tab, mode = 'mix') {
  activeTab = tab
  return send('toolbar', { mode, tabId: tab.id, windowId: tab.windowId })
}
const until = async (predicate) => {
  for (let i = 0; i < 100; i++) {
    if (predicate()) return
    await wait(5)
  }
  assert.fail('Expected background task did not finish')
}
test('Silent tabs open studio, audible tabs connect only on explicit action', async () => {
  const tab = { windowId: 5, id: 13, url: 'https://example.org/', title: 'Player' }
  await toolbar(tab, 'mini')
  assert.equal(studio.windowId, 5)
  assert.equal(audio, false)
  await toolbar({ ...tab, audible: true })
  assert.equal((await send('info')).tabId, 13)
  assert.equal(calls.find((x) => x.type === 'attach').id, 'test-source-13')
  await send('detach')
  assert.equal((await send('info')).tabId, undefined)
})
test('Personal device cues without any network, timer pause and reset', async () => {
  await send('prefs', { patch: { topics: 'Data structures', name: 'Test' } })
  await send('time', { cmd: 'toggle' })
  assert.ok(alarm > Date.now())
  await until(() => device.length === 1)
  assert.match(device[0], /Test.*Data structures/)
  await send('time', { cmd: 'toggle' })
  assert.equal(alarm, 0)
  assert.equal(local.values.timer.paused, true)
  await send('time', { cmd: 'reset' })
  assert.equal(local.values.timer.phase, 'idle')
  assert.equal(requests, 0)
})
test('Gemini key stays out of the UI, cache replays, errors fall back to the device', async () => {
  await send('key', { value: 'sample-only', persist: false })
  assert.ok(!local.values.key && session.values.key)
  await send('prefs', { patch: { voice: 'gemini' } })
  await send('voiceTest')
  await until(() => session.values.voiceStatus.includes('cue ready'))
  assert.equal(requests, 1)
  assert.equal(calls.at(-1).type, 'say')
  await send('voiceTest')
  await until(() => session.values.voiceStatus.includes('cached'))
  assert.equal(requests, 1)
  assert.doesNotMatch(JSON.stringify(await send('info')), /sample-only/)
  assert.doesNotMatch(JSON.stringify(calls), /sample-only/)
  await send('persist', { persist: true })
  assert.ok(local.values.key && !session.values.key)
  await send('clearCache')
  assert.equal(cache.size, 0)
  status = 429
  await send('voiceTest')
  await until(() => device.length === 2)
  assert.match(session.values.voiceStatus, /429/)
  await send('key', { value: '' })
  assert.ok(!(await send('info')).hasKey)
})

test('Paused-tab shortcut and two unrelated web players reuse saved settings', async () => {
  const one = { windowId: 5, id: 23, url: 'https://example.org/lecture', title: 'Lecture' }
  const two = {
    windowId: 5,
    id: 24,
    url: 'https://media.example.com/player',
    title: 'Player',
    audible: true,
  }
  await send('prefs', { patch: { master: 71 } })
  await chrome.commands.onCommand.emit('mix-tab', one)
  await toolbar(two)
  const attached = calls.filter((m) => m.type === 'attach').slice(-2)
  assert.deepEqual(
    attached.map((m) => m.tabId),
    [23, 24],
  )
  assert.ok(attached.every((m) => m.s.master === 71))
  await toolbar(two)
  assert.equal((await send('info')).sources.length, 2)
  await send('detach', { tabId: 23 })
  assert.deepEqual(session.values.sourceIds, [24])
  await chrome.tabs.onRemoved.emit(24)
  assert.deepEqual(session.values.sourceIds, [])
})
test('Break suggestion is opt-in, validates responses and leaves the saved timer untouched', async () => {
  const goal = { minutes: 180, countBy: 'total', from: '13:20', topic: 'Python' }
  const timer = structuredClone(local.values.timer)
  const prefs = structuredClone(local.values.prefs)
  const before = requests
  assert.match((await send('suggest', goal)).provider, /Local plan/)
  assert.equal(requests, before)
  await send('key', { value: 'example-only' })
  const old = globalThis.fetch
  let tries = 0
  globalThis.fetch = async (url, options) => {
    tries++
    assert.equal(options.headers['x-goog-api-key'], 'example-only')
    const body = JSON.parse(options.body)
    assert.equal(body.store, false)
    assert.match(body.input, /13:20/)
    assert.match(body.input, /Python/)
    assert.doesNotMatch(options.body, /example-only|Data structures|example\.org/)
    if (tries === 3) return Response.json({}, { status: 429 })
    const text = JSON.stringify({ work: 40, rest: tries === 1 ? 10 : 4500, longRest: 20 })
    return Response.json({ steps: [{ type: 'model_output', content: [{ type: 'text', text }] }] })
  }
  try {
    const candidate = await send('suggest', goal)
    assert.equal(candidate.provider, 'Gemini suggestion')
    assert.equal(candidate.plan.every, 3)
    assert.equal(candidate.plan.longRest, 20)
    assert.match((await send('suggest', goal)).provider, /local plan/)
    assert.match((await send('suggest', goal)).provider, /429/)
    assert.deepEqual(local.values.timer, timer)
    assert.deepEqual(local.values.prefs, prefs)
    assert.equal(tries, 3)
  } finally {
    globalThis.fetch = old
    await send('key', { value: '' })
  }
})

test('Coach requests one current phase at a time, waits for text before speech and cancels stale work', async () => {
  const old = globalThis.fetch
  const requests = []
  const sayCount = () => calls.filter((m) => m.type === 'say').length
  const spoken = sayCount()
  const text = () =>
    Response.json({
      output_text: JSON.stringify({ line: 'Kursi se uth kar thodi der stretching kar lijiye.' }),
    })
  let release
  globalThis.fetch = async (url, opts) => {
    const payload = JSON.parse(opts.body)
    requests.push({ payload, signal: opts.signal })
    if (payload.response_format.type === 'audio')
      return Response.json({ output_audio: { data: 'synthetic-example' } })
    if (requests.length === 1)
      return new Promise((resolve) => {
        release = () => resolve(text())
      })
    if (requests.length === 5)
      return new Promise((_, reject) =>
        opts.signal.addEventListener('abort', () => reject(Error('cancelled'))),
      )
    return text()
  }
  try {
    await send('time', { cmd: 'reset' })
    await send('key', { value: 'example-only' })
    await send('prefs', {
      patch: {
        name: 'Prashant',
        language: 'hi',
        voice: 'gemini',
        topics: 'Python, SQL',
        contextCoach: true,
        work: 40,
        rest: 10,
        longRest: 20,
        every: 3,
        rounds: 4,
      },
    })
    await send('time', { cmd: 'start' })
    await until(() => requests.length === 1)
    const current = (i) => JSON.parse(requests[i].payload.input.split('\n').at(-1))
    assert.equal(current(0).context.event, 'focus')
    assert.equal(current(0).context.targetStudyMinutes, 160)
    assert.equal(current(0).context.history.length, 0)
    assert.equal(current(0).previous, '')
    assert.equal(sayCount(), spoken)
    await send('time', { cmd: 'tick' })
    assert.equal(requests.length, 1)
    release()
    await until(() => sayCount() === spoken + 1)
    assert.equal(requests.length, 2)
    assert.equal(requests[1].payload.response_format.type, 'audio')
    assert.match(requests[1].payload.input[0].content[0].text, /Prashant.*Python.*stretching/)
    await send('time', { cmd: 'toggle' })
    await send('time', { cmd: 'toggle' })
    assert.equal(requests.length, 2)
    local.values.timer.end -= 12 * 60000
    await send('time', { cmd: 'skip' })
    await until(() => sayCount() === spoken + 2)
    assert.equal(requests.length, 4)
    assert.equal(current(2).context.event, 'break')
    assert.equal(current(2).context.breakNumber, 1)
    assert.equal(current(2).context.history.length, 1)
    assert.equal(current(2).context.history[0].seconds, 720)
    assert.equal(current(2).context.pauses, 1)
    assert.equal(current(2).context.skips, 1)
    assert.match(current(2).previous, /stretching/)
    assert.match(requests[3].payload.input[0].content[0].text, /pehla break.*10 minute/)
    await send('time', { cmd: 'skip' })
    await until(() => requests.length === 5)
    assert.equal(current(4).context.subject, 'SQL')
    await send('time', { cmd: 'reset' })
    assert.equal(requests[4].signal.aborted, true)
    assert.equal(requests.length, 5)
    assert.equal(sayCount(), spoken + 2)
    await send('prefs', { patch: { voice: 'device', contextCoach: false } })
    const before = device.length
    await send('time', { cmd: 'start' })
    await until(() => device.length === before + 1)
    assert.equal(requests.length, 5)
  } finally {
    await send('time', { cmd: 'reset' })
    await send('key', { value: '' })
    globalThis.fetch = old
  }
})
test('Playback commands target only the most recently connected player', async () => {
  const scripts = [],
    overlays = []
  chrome.scripting = {
    executeScript: async (options) => {
      if (options.func.name === 'mountMini') overlays.push(options)
      else scripts.push(options)
      return [{ result: true }]
    },
  }
  await assert.rejects(send('player', { action: 'play' }), /Connect/)
  for (const id of [43, 44])
    await toolbar({
      id,
      windowId: 5,
      url: 'https://example.org',
      title: 'Remote',
      audible: true,
    })
  assert.equal(overlays.length, 2)
  assert.deepEqual(overlays[0].target, { tabId: 43 })
  assert.equal(overlays[1].args[2].here, true)
  assert.equal(overlays[0].args[2].connected, true)
  await send('player', { action: 'play' })
  assert.deepEqual(scripts[0].target, { tabId: 44 })
  assert.deepEqual(scripts[0].args, ['play'])
  assert.equal(scripts[0].func.name, 'operatePlayer')
  await send('detach', { tabId: 44 })
  await send('player', { action: 'next' })
  assert.deepEqual(scripts[1].target, { tabId: 43 })
  await assert.rejects(send('player', { action: 'invalid' }), /Unknown player action/)
  assert.equal(scripts.length, 2)
  await send('detach')
})

test('Overlay only sees compact presentation state, shares live timer and ignores stale actions', async () => {
  const mini = (data) =>
    new Promise((resolve, reject) => {
      chrome.runtime.onMessage.emit(
        { to: 'worker', type: 'mini', ...data },
        { id: 'test', frameId: 0, url: 'https://example.com/', tab: { windowId: 5, id: 100 } },
        (r) => (r.error ? reject(Error(r.error)) : resolve(r)),
      )
    })
  await send('prefs', { patch: { voice: 'off', topics: 'Private example', contextCoach: true } })
  await send('key', { value: 'sample-only' })
  const view = await mini({ cmd: 'status' })
  assert.doesNotMatch(JSON.stringify(view), /Private example|sample-only|Prashant/)
  const pre = await mini({ cmd: 'preview', minutes: 120 })
  assert.equal(pre.focus, 120)
  assert.equal(pre.rest, 20)
  assert.equal(local.values.timer.phase, 'idle')
  const focus = await mini({ cmd: 'start', minutes: 120, expected: view.id })
  assert.equal(focus.rounds, 3)
  assert.equal(focus.active, true)
  assert.equal(focus.phase, 'Focus')
  const b = await mini({ cmd: 'skip', expected: focus.id })
  assert.equal(b.phase, 'Short break')
  const repeat = await mini({ cmd: 'skip', expected: focus.id })
  assert.equal(repeat.id, b.id)
  const paused = await mini({ cmd: 'toggle', expected: b.id })
  assert.equal(paused.paused, true)
  await mini({ cmd: 'bed', value: '21:45' })
  await mini({ cmd: 'theme', name: 'Ember' })
  await mini({ cmd: 'mix', name: 'Instrumental' })
  assert.equal(local.values.prefs.mix.vocal, 0)
  assert.equal(local.values.prefs.theme, 'Ember')
  assert.ok(local.values.prefs.bedAt > Date.now())
  assert.equal(local.values.timer.paused, true)
  await assert.rejects(mini({ cmd: 'theme', name: 'bogus' }))
  await assert.rejects(mini({ cmd: 'voiceTest' }))
  await mini({ cmd: 'reset', expected: paused.id })
  assert.equal(local.values.timer.phase, 'idle')
  await send('key', { value: '' })
})

test('End, reset and revised partial sessions persist once. Mini receives only daily totals', async () => {
  const { timerId } = await import('../focus.mjs')
  const original = Date.now
  let now = +new Date(2026, 7, 3, 10)
  try {
    Date.now = () => now
    await local.remove('studyLedger')
    await send('prefs', { patch: { voice: 'off', work: 25, rounds: 1, lastWork: 0 } })
    await send('time', { cmd: 'toggle' })
    now += 60000
    await send('adjust', { expected: timerId(local.values.timer), minutes: 2 })
    for (let i = 0; i < 3; i++) {
      now += 30000
      await send('pulse')
    }
    now += 30000
    await send('time', { cmd: 'tick' })
    assert.equal(local.values.timer.phase, 'done')
    await send('time', { cmd: 'reset' })
    assert.equal(Object.keys(local.values.studyLedger).length, 1)
    now += 60000
    await send('time', { cmd: 'toggle' })
    now += 60000
    await send('editPlan', { expected: timerId(local.values.timer), patch: { work: 20, rounds: 2 } })
    assert.equal(local.values.timer.end - now, 19 * 60000)
    await send('time', { cmd: 'skip' })
    now += 30000
    await send('pulse')
    now += 60000
    await send('time', { cmd: 'reset' })
    assert.equal(Object.keys(local.values.studyLedger).length, 2)
    const stats = await new Promise((resolve) =>
      chrome.runtime.onMessage.emit(
        { to: 'worker', type: 'mini', cmd: 'today' },
        { id: 'test', frameId: 0, url: 'https://example.com', tab: { id: 100 } },
        resolve,
      ),
    )
    assert.deepEqual(stats, { study: '4m', breakTime: '1m 30s', breaks: 1, sessions: 2 })
    assert.doesNotMatch(
      JSON.stringify(local.values.studyLedger),
      /Private example|Prashant|topics|key/,
    )
  } finally {
    Date.now = original
  }
})

// A browser restart clears storage.session. A service-worker wake does not.
async function simulate(run) {
  const actual = Date.now
  const base = +new Date(2026, 11, 26, 10)
  let now = base
  try {
    Date.now = () => now
    opened = [{ id: 5 }]
    await local.remove('timer')
    await local.remove('studyLedger')
    for (const k of Object.keys(session.values)) await session.remove(k)
    await send('prefs', {
      patch: {
        work: 40,
        rest: 10,
        longRest: 20,
        every: 3,
        rounds: 4,
        lastWork: 0,
        voice: 'off',
        master: 70,
        voiceVolume: 85,
      },
    })
    await run({
      advance: (ms) => {
        now += ms
      },
      pulse: async (ms = 30000) => {
        now += ms
        await chrome.alarms.onAlarm.emit({ name: 'flowtone-presence' })
      },
      restart: async () => {
        for (const k of Object.keys(session.values)) await session.remove(k)
        await chrome.runtime.onStartup.emit()
      },
      get: () => local.values.timer,
      base,
    })
  } finally {
    Date.now = actual
    opened = [{ id: 5 }]
    await local.remove('timer')
    await local.remove('studyLedger')
    for (const k of Object.keys(session.values)) await session.remove(k)
  }
}
test('A four-round plan closed after round one saves one round with no fabricated breaks', () =>
  simulate(async ({ advance, pulse, restart, get, base }) => {
    await send('time', { cmd: 'start' })
    assert.equal(scheduled.get('flowtone-presence').periodInMinutes, 0.5)
    for (let i = 0; i < 80; i++) await pulse()
    assert.equal(get().phase, 'break')
    const count = device.length
    advance(20 * 3600000)
    await restart()
    assert.equal(get().phase, 'break')
    assert.equal(get().paused, true)
    assert.equal(get().left, 600000)
    assert.ok(!scheduled.has('flowtone-presence'))
    await chrome.alarms.onAlarm.emit({ name: 'phase' })
    await send('time', { cmd: 'reset' })
    assert.deepEqual(Object.values(local.values.studyLedger[base].days)[0], {
      focus: 2400000,
      break: 0,
      paused: 0,
      rounds: 1,
      breaks: 0,
      sessions: 1,
    })
    assert.equal(device.length, count)
  }))
test('Closing one window stays active. Last window pauses and no startup can silently resume', () =>
  simulate(async ({ advance, pulse, get, restart }) => {
    await send('time', { cmd: 'start' })
    await pulse()
    await chrome.windows.onRemoved.emit(8)
    assert.ok(!get().paused)
    advance(12345)
    opened = []
    await chrome.windows.onRemoved.emit(5)
    assert.ok(get().paused)
    assert.equal(get().left, 2400000 - 42345)
    opened = [{ id: 7 }]
    advance(8000000)
    await restart()
    assert.equal(get().left, 2400000 - 42345)
    const view = await send('snapshot')
    const { timerId } = await import('../focus.mjs')
    const expected = timerId(view.timer)
    await send('time', { cmd: 'resume', expected })
    assert.ok(!get().paused)
    assert.equal(get().end - Date.now(), 2400000 - 42345)
    await send('time', { cmd: 'pause', expected })
    assert.ok(!get().paused)
  }))
test('Cold popup read before startup and alarms after sleep cannot manufacture phases or speech', () =>
  simulate(async ({ advance, pulse, get }) => {
    await send('time', { cmd: 'start' })
    await pulse()
    await send('prefs', { patch: { voice: 'device' } })
    await session.remove('clockRun')
    advance(4000)
    const first = await send('snapshot')
    assert.equal(first.timer.left, 2370000)
    const before = device.length
    await chrome.runtime.onStartup.emit()
    await send('time', { cmd: 'resume' })
    await pulse()
    advance(7000000)
    await chrome.alarms.onAlarm.emit({ name: 'phase' })
    assert.ok(get().paused)
    assert.equal(get().phase, 'focus')
    assert.equal(get().left, 2340000)
    assert.equal(device.length, before)
  }))
test('Waiting is canceled on restart. With Chrome open scheduled intervals still run normally', () =>
  simulate(async ({ advance, pulse, restart, get }) => {
    await send('time', { cmd: 'schedule', from: '10:01' })
    advance(121000)
    await restart()
    assert.equal(get().phase, 'idle')
    assert.ok(get().missedSchedule)
    assert.equal(local.values.studyLedger, undefined)
    await send('time', { cmd: 'schedule', from: '10:03' })
    await pulse()
    await pulse()
    assert.equal(get().phase, 'focus')
    assert.ok(!get().paused)
  }))
test('Popup snapshot never connects a player. Mini, pause and resume have separate explicit actions', () =>
  simulate(async ({ get }) => {
    const tab = { id: 99, windowId: 5, audible: true, url: 'https://example.org', title: 'Lecture' }
    const n = calls.filter((x) => x.type === 'attach').length
    await send('snapshot')
    assert.equal(get(), undefined)
    await toolbar(tab, 'mini')
    assert.equal(calls.filter((x) => x.type === 'attach').length, n)
    await send('time', { cmd: 'start' })
    await send('time', { cmd: 'pause' })
    await send('time', { cmd: 'pause' })
    assert.equal(get().paused, true)
    await send('time', { cmd: 'resume' })
    assert.equal(get().paused, false)
    await toolbar(tab, 'mix')
    assert.equal(calls.filter((x) => x.type === 'attach').length, n + 1)
    await send('detach')
  }))
test('Muted cues never call Gemini and mute survives a replacement offscreen engine', () =>
  simulate(async () => {
    let requests = 0
    const old = globalThis.fetch
    const oldAudio = audio
    try {
      globalThis.fetch = async () => {
        requests++
        throw Error('Unexpected API call')
      }
      await send('key', { value: 'example-only' })
      await send('prefs', { patch: { master: 0, voice: 'gemini', contextCoach: true } })
      await send('time', { cmd: 'start' })
      await wait(15)
      await send('mute')
      audio = false
      assert.equal((await send('info')).muted, true)
      await send('prefs', { patch: { master: 75 } })
      await send('time', { cmd: 'skip' })
      await send('voiceTest')
      await wait(15)
      assert.equal(requests, 0)
      await send('scene', { name: 'Mist' })
      assert.equal(calls.at(-1).userMuted, true)
      await send('mute')
      assert.equal(session.values.mixMuted, false)
    } finally {
      audio = oldAudio
      globalThis.fetch = old
    }
  }))
