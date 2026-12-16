// Читає, що зараз грає на вкладці SoundCloud, і передає це розширенню.
// Спершу беремо дані з «медіасесії» браузера (те, що видно в системних медіакнопках),
// а якщо їх немає — з нижньої панелі плеєра SoundCloud.
function readTrack() {
  const badge = document.querySelector('.playbackSoundBadge__titleLink');
  const artistEl = document.querySelector('.playbackSoundBadge__lightLink');
  const art = document.querySelector('.playbackSoundBadge .image span, .playbackSoundBadge .sc-artwork span');
  const playBtn = document.querySelector('.playControls__play, .playControl');
  const md = navigator.mediaSession && navigator.mediaSession.metadata;

  const title = (md && md.title) || (badge && (badge.getAttribute('title') || badge.textContent.trim())) || '';
  if (!title) return null;
  const artist = (md && md.artist) || (artistEl && (artistEl.getAttribute('title') || artistEl.textContent.trim())) || '';
  let artwork = md && md.artwork && md.artwork.length ? md.artwork[md.artwork.length - 1].src : '';
  if (!artwork && art) { const m = /url\("?([^")]+)"?\)/.exec(art.style.backgroundImage || ''); if (m) artwork = m[1]; }
  const href = badge && badge.getAttribute('href');
  const url = href ? new URL(href.split('?')[0], 'https://soundcloud.com').href : '';
  let playing;
  if (navigator.mediaSession && navigator.mediaSession.playbackState !== 'none') playing = navigator.mediaSession.playbackState === 'playing';
  else playing = !!(playBtn && playBtn.classList.contains('playing'));
  return { title: artist ? `${artist} — ${title}` : title, url, artwork, playing, position: readPosition() };
}

// Де зараз трек (у мілісекундах): з повзунка внизу SoundCloud або з тексту «1:23».
const parseTime = (txt) => { const m = String(txt || '').match(/(\d+:)?\d+:\d{2}/); if (!m) return null;
  return m[0].split(':').reduce((a, x) => a * 60 + +x, 0) * 1000; };
function readPosition() {
  const passed = document.querySelector('.playbackTimeline__timePassed span[aria-hidden], .playbackTimeline__timePassed span:last-child, .playbackTimeline__timePassed');
  const durEl = document.querySelector('.playbackTimeline__duration span[aria-hidden], .playbackTimeline__duration span:last-child, .playbackTimeline__duration');
  const bar = document.querySelector('.playbackTimeline__progressWrapper[aria-valuenow]');
  const dur = durEl ? parseTime(durEl.textContent) : null;
  if (bar) {
    const now = +bar.getAttribute('aria-valuenow'), max = +bar.getAttribute('aria-valuemax');
    if (Number.isFinite(now) && max > 0) {
      // SoundCloud може давати секунди або мілісекунди — порівнюємо з тривалістю треку
      if (dur && Math.abs(max - dur) < Math.abs(max * 1000 - dur)) return Math.round(now);
      return Math.round(now * 1000);
    }
  }
  return passed ? parseTime(passed.textContent) : null;
}

let last = '';
let lastSent = 0, lastPos = null, lastPosAt = 0, lastPlaying = false;
function tick() {
  let t; try { t = readTrack(); } catch { return; }
  const key = JSON.stringify(t && { title: t.title, url: t.url, artwork: t.artwork, playing: t.playing });
  // Перемотка: позиція стрибнула більше ніж на 3 с від очікуваної
  let jumped = false;
  if (t && t.position != null && lastPos != null) {
    const expected = lastPos + (lastPlaying ? Date.now() - lastPosAt : 0);
    jumped = Math.abs(t.position - expected) > 3000;
  }
  if (t) { lastPos = t.position; lastPosAt = Date.now(); lastPlaying = t.playing; }
  // Надсилаємо одразу, коли щось змінилося (трек, пауза, перемотка), і раз на 30 секунд, щоб друзі бачили, що ти ще слухаєш
  if (key !== last || jumped || (t && t.playing && Date.now() - lastSent > 30000)) {
    last = key; lastSent = Date.now();
    chrome.runtime.sendMessage({ type: 'track', track: t }).catch(() => {});
  }
}
setInterval(tick, 1000);
tick();
window.addEventListener('pagehide', () => chrome.runtime.sendMessage({ type: 'track', track: null }).catch(() => {}));
