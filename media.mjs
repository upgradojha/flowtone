// This function runs in the selected tab's isolated world only on a player button click.
// It is serialized by chrome.scripting, so keep it free of extension-scope references.
export async function operatePlayer(action) {
  const site = location.hostname
  const buttons = {
    'music.youtube.com': {
      prev: 'ytmusic-player-bar .previous-button, ytmusic-player-bar #previous-button',
      play: 'ytmusic-player-bar #play-pause-button, ytmusic-player-bar .play-pause-button',
      next: 'ytmusic-player-bar .next-button, ytmusic-player-bar #next-button',
    },
    'open.spotify.com': {
      prev: '[data-testid="control-button-skip-back"]',
      play: '[data-testid="control-button-playpause"]',
      next: '[data-testid="control-button-skip-forward"]',
    },
    'soundcloud.com': {
      prev: 'button.playControls__prev',
      play: 'button.playControls__play',
      next: 'button.playControls__next',
    },
    'youtube.com': {
      prev: '.html5-video-player .ytp-prev-button',
      play: '.html5-video-player .ytp-play-button',
      next: '.html5-video-player .ytp-next-button',
    },
  }
  const selector = buttons[site.replace(/^(www|m)\./, '')]?.[action]
  const enabled = (el) =>
    el && !el.disabled && el.getAttribute('aria-disabled') !== 'true' && !el.hidden
  const button = selector ? document.querySelector(selector) : null
  if (enabled(button)) {
    button.click()
    return true
  }
  const players = [...document.querySelectorAll('video,audio')].filter(
    (x) => x.currentSrc || x.srcObject,
  )
  const item =
    players.find((x) => !x.paused && !x.muted && !x.ended) ||
    players.find((x) => !x.paused && !x.ended) ||
    players.find((x) => x.currentTime > 0) ||
    players[0]
  if (action === 'play' && item) {
    if (item.paused || item.ended) await item.play()
    else item.pause()
    return true
  }
  if (action === 'prev' || action === 'next') {
    const track = action === 'prev' ? 'previous' : 'next'
    const explicit = document.querySelector(
      'button[aria-label="' +
        track +
        ' track" i],button[aria-label="' +
        track +
        ' song" i],button[title="' +
        track +
        ' track" i]',
    )
    if (enabled(explicit)) {
      explicit.click()
      return true
    }
  }
  return false
}
