// Visual choices only. Theme changes never rewrite audio or session settings.
export const themes = {
  Tide: ['#090e13', '#141c24', '#8bf4c5', '#42dabb', '#8e79f7', '#12252e'],
  Iris: ['#100d1c', '#231d34', '#d4b7ff', '#ab70ff', '#ee85b4', '#2b1b40'],
  Ember: ['#160f11', '#291c1d', '#ffc790', '#f99151', '#ec547d', '#381e1f'],
  Glacier: ['#080e1b', '#151f36', '#a5dbff', '#47a4ff', '#5df0e4', '#132946'],
  Noir: ['#070708', '#18181a', '#fafafa', '#a9abb5', '#717780', '#1e2025'],
}
export function applyTheme(node, name) {
  const palette = themes[name] || themes.Tide
  const keys = ['bg', 'panel', 'accent', 'edge', 'other', 'wash']
  palette.forEach((color, i) => node.style.setProperty('--' + keys[i], color))
}
