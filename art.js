import { themes } from './themes.mjs'
// All illustrations are drawn locally at display resolution.
const pi = Math.PI
function gradient(c, stops, x = 0, y = 0, w = 0, h = 1) {
  const g = c.createLinearGradient(x, y, w, h)
  stops.forEach((color, i) => g.addColorStop(i / (stops.length - 1), color))
  return g
}
function glow(c, x, y, r, color) {
  const g = c.createRadialGradient(x, y, 0, x, y, r)
  g.addColorStop(0, color)
  g.addColorStop(1, color.slice(0, 7) + '00')
  c.fillStyle = g
  c.fillRect(x - r, y - r, r * 2, r * 2)
}
function surface(canvas, w, h) {
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w
    canvas.height = h
  }
  return canvas.getContext('2d', { alpha: false })
}
const palettes = [
  ['#0f4c65', '#51b9be', '#caf1cc', '#367991', '#16556b', '#082f44'],
  ['#362660', '#9473c6', '#e0bce6', '#7366ab', '#52447e', '#282044'],
  ['#9d433e', '#f49368', '#ffdb98', '#ce6749', '#913f42', '#431f32'],
  ['#002e30', '#138a74', '#c9f8bd', '#258476', '#16534a', '#0c3436'],
]
export function cover(canvas, k) {
  const w = 512,
    h = 360,
    c = surface(canvas, w, h),
    colors = palettes[k]
  let seed = 213 + k * 97
  const rand = () => {
    seed = (seed * 16807) % 2147483647
    return seed / 2147483647
  }
  c.fillStyle = gradient(c, colors.slice(0, 3), 0, 0, 0, 255)
  c.fillRect(0, 0, w, h)
  for (let j = 0; j < 70; j++) {
    c.fillStyle = '#ffffdd65'
    c.fillRect(rand() * w, rand() * 145, rand() * 3, 2)
  }
  const sx = [340, 130, 324, 255][k],
    sy = [147, 112, 146, 159][k]
  glow(c, sx, sy, 154, '#fff7c1a8')
  if (k !== 3) {
    c.fillStyle = k === 2 ? '#fff3bb' : '#fffdecc9'
    c.beginPath()
    c.arc(sx, sy, [35, 24, 57][k], 0, 2 * pi)
    c.fill()
  } else {
    c.strokeStyle = '#d6ffe28a'
    c.lineWidth = 1.8
    for (let i = 0; i < 21; i++) {
      c.beginPath()
      c.ellipse(sx, sy, 55 + i * 7, 100 - i * 2.8, i * 0.19, 0, 2 * pi)
      c.stroke()
    }
  }
  for (let i = 0; i < 3; i++) {
    let noise = 0
    c.beginPath()
    c.moveTo(0, h)
    for (let x = 0; x <= w; x += 2) {
      noise = noise * 0.95 + rand() * 4 - 2
      const a = x / w,
        yf = 162 + i * 38 + 17 * Math.sin(a * 7 + i * 3 + k) + 24 * Math.cos(a * 11 - i * 2 + k)
      const y =
        k === 0 && i > 0
          ? 202 + i * 23 + 5 * Math.sin(x / 37 + i * 4)
          : yf + noise + 9 * Math.sin(a * 28 + i + k)
      c.lineTo(x, y)
    }
    c.lineTo(w, h)
    c.fillStyle = colors[3 + i]
    c.fill()
    if (k === 0)
      for (let j = 0; j < 112; j++) {
        c.fillStyle = '#bdfaf839'
        c.fillRect(rand() * w, 240 + rand() * 120, 10 + 42 * rand(), rand() * 3)
      }
    if (k === 1) glow(c, 380, 180 + i * 32, 155, '#ffe6ff34')
  }
  c.globalAlpha = 0.07
  for (let j = 0; j < 12500; j++) {
    c.fillStyle = rand() > 0.5 ? 'black' : 'white'
    c.fillRect(rand() * w, rand() * h, 2, 2)
  }
  c.globalAlpha = 1
}
export function draw(canvas, mode, t, signal, rest = false, theme = 'Tide') {
  const scale = Math.min(window.devicePixelRatio || 1, 1.5)
  const w = Math.round(canvas.clientWidth * scale),
    h = Math.round(canvas.clientHeight * scale)
  if (!w || !h) return
  const c = surface(canvas, w, h)
  const { spectrum: bins = [], waveform: wave = [] } = signal || {}
  let energy = 0
  for (let i = 0; i < 40; i++) energy += (bins[i] || 0) / 10200
  const [bg, panel, accent, aura, sideColor, wash] = themes[theme] || themes.Tide
  c.fillStyle = gradient(c, [panel, wash, panel, bg], 0, 0, 0, h)
  c.fillRect(0, 0, w, h)
  const teal = rest ? sideColor : aura,
    violet = rest ? aura : sideColor
  glow(c, 0, h * 0.6, w * 0.48, teal + '48')
  glow(c, w, h * 0.63, w * 0.5, violet + '45')
  const colors = gradient(c, [teal, accent, sideColor, violet], 0, 0, w, 0)
  c.strokeStyle = colors
  c.lineWidth = 1.1 * scale
  const hasAudio = energy > 0.002
  if (mode === 'Spectrum') {
    const n = 88,
      u = w / n
    c.fillStyle = colors
    for (let i = 0; i < n; i++) {
      const a = i / n
      const value = hasAudio
        ? bins[Math.floor(a * a * 360)] / 255
        : 0.14 + 0.12 * Math.sin(a * 33 + t)
      c.globalAlpha = 0.36 + value * 0.44
      const size = 3 + value * value * h * 0.21
      c.beginPath()
      c.roundRect(i * u, h * 0.69 - size / 2, u * 0.52, size, 3)
      c.fill()
    }
  } else if (mode === 'Scope') {
    for (let j = 0; j < 9; j++) {
      c.beginPath()
      for (let i = 0; i < 512; i++) {
        const value = hasAudio ? (wave[i * 2] - 128) / 128 : 0.1 * Math.sin(t + i * 0.055)
        c.lineTo((i * w) / 511, h * (0.67 + value * 0.24 + j * 0.008))
      }
      c.globalAlpha = 0.9 / (1 + j)
      c.stroke()
    }
  } else if (mode === 'Orbit') {
    for (let j = 0; j < 23; j++) {
      c.beginPath()
      for (let i = 0; i <= 360; i++) {
        const a = (i * pi) / 180
        const r =
          h *
          (0.314 +
            j * 0.003 +
            0.015 * Math.sin(5 * a + t + j * 0.13) +
            (bins[Math.round(140 * (1 - Math.cos(a)))] || 0) / 4100)
        c.lineTo(w / 2 + Math.cos(a) * r, h * 0.48 + Math.sin(a) * r)
      }
      c.globalAlpha = 0.12 + (0.4 * j) / 23
      c.stroke()
    }
  } else {
    // Two rippling sets of contours recede behind the clock.
    if (mode === 'Still') t = 0
    for (let side = 0; side < 2; side++) {
      for (let j = 0; j < 45; j++) {
        const u = j / 44
        c.beginPath()
        for (let i = 0; i <= 200; i++) {
          const x = i / 200,
            a = side ? 1 - x : x
          const ridge = Math.exp(-(((a - 0.12 - 0.11 * u) * 4.5) ** 2))
          const bend = Math.sin(a * 9 + t + u * 1.9 + side) * 0.07
          const amp = mode === 'Still' ? 0 : energy * 0.105
          const y =
            0.685 +
            0.19 * u -
            ridge * (0.29 + amp - 0.18 * u) +
            bend +
            Math.sin(a * 17 - t + u * 6 + side) * 0.021
          c.lineTo(x * w, y * h)
        }
        c.globalAlpha = 0.44 - 0.35 * u
        c.stroke()
      }
    }
  }
  c.globalAlpha = 1
  glow(c, w * 0.5, h * 0.394, w * 0.35, '#111c28d0')
  c.fillStyle = gradient(c, ['#0a122000', '#0b111cd9'], 0, h * 0.64, 0, h)
  c.fillRect(0, h * 0.64, w, h * 0.36)
}
