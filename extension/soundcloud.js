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
  return { title: artist ? `${artist} — ${title}` : title, url, artwork, playing };
}

let last = '';
let lastSent = 0;
function tick() {
  let t; try { t = readTrack(); } catch { return; }
  const key = JSON.stringify(t);
  // Надсилаємо одразу, коли щось змінилося, і раз на 30 секунд, щоб друзі бачили, що ти ще слухаєш
  if (key !== last || (t && t.playing && Date.now() - lastSent > 30000)) {
    last = key; lastSent = Date.now();
    chrome.runtime.sendMessage({ type: 'track', track: t }).catch(() => {});
  }
}
setInterval(tick, 3000);
tick();
window.addEventListener('pagehide', () => chrome.runtime.sendMessage({ type: 'track', track: null }).catch(() => {}));
