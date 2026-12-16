// Маленьке вікно розширення: показує, чи воно підключене і що надсилає.
const T = {
  uk: { on: '✓ Підключено. Друзі бачать, що ти слухаєш на SoundCloud.', off: 'Відкрий сайт Listen Together і увійди в акаунт, тоді розширення підключиться саме.', err: 'Не вдалося надіслати трек. Перевір інтернет або відкрий сайт ще раз.', now: 'Зараз: ', none: 'Зараз на SoundCloud нічого не грає.' },
  en: { on: '✓ Connected. Friends can see what you play on SoundCloud.', off: 'Open the Listen Together site and log in, and the extension will connect itself.', err: 'Couldn’t send the track. Check your connection or open the site again.', now: 'Now: ', none: 'Nothing is playing on SoundCloud.' },
  es: { on: '✓ Conectado. Tus amigos ven lo que escuchas en SoundCloud.', off: 'Abre la web de Listen Together e inicia sesión; la extensión se conectará sola.', err: 'No se pudo enviar la canción. Revisa la conexión o abre la web de nuevo.', now: 'Ahora: ', none: 'No suena nada en SoundCloud.' },
  zh: { on: '✓ 已连接。朋友可以看到你在 SoundCloud 上听什么。', off: '打开 Listen Together 网站并登录，扩展会自动连接。', err: '无法发送歌曲。请检查网络或重新打开网站。', now: '正在播放：', none: 'SoundCloud 上没有在播放。' },
};
const lang = Object.keys(T).find(l => (navigator.language || '').toLowerCase().startsWith(l)) || 'uk';
const t = T[lang];
chrome.storage.local.get(['token', 'lastOk', 'lastSend', 'lastTrack']).then((s) => {
  document.getElementById('state').textContent = !s.token ? t.off : (s.lastSend && !s.lastOk ? t.err : t.on);
  document.getElementById('track').textContent = s.token ? (s.lastTrack ? t.now + s.lastTrack.title : t.none) : '';
});
