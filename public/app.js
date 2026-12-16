// Слухаємо разом — логіка в браузері.
const $ = (id) => document.getElementById(id);
let ws, widget, currentUrl = null, room, name;
let roomState = null, clockOffset = 0;      // різниця між годинником сервера і нашим
let suppressUntil = 0;                       // ігноруємо події плеєра, які ми самі викликали

if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js');

// ---------- Вхід ----------
const pathRoom = location.pathname.startsWith('/room/') ? location.pathname.slice(6) : '';
$('room').value = decodeURIComponent(pathRoom) || localStorage.getItem('lt-room') || '';
$('name').value = localStorage.getItem('lt-name') || '';
$('joinBtn').onclick = () => {
  name = $('name').value.trim() || 'Гість';
  room = ($('room').value.trim().toLowerCase().replace(/[^a-z0-9-]/g, '') || 'lobby');
  localStorage.setItem('lt-name', name); localStorage.setItem('lt-room', room);
  history.replaceState(null, '', '/room/' + room);
  $('join').hidden = true; $('app').hidden = false; $('roomName').textContent = room;
  connect();
};
$('shareBtn').onclick = async () => {
  const link = `${location.origin}/room/${room}`;
  if (navigator.share) try { return await navigator.share({ title: 'Слухаємо разом', url: link }); } catch {}
  await navigator.clipboard.writeText(link); status('Посилання скопійовано: ' + link);
};

// ---------- Зв'язок із сервером ----------
function connect() {
  ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host);
  ws.onopen = () => { send({ type: 'hello', name, room }); status('На зв\'язку ✅'); };
  ws.onclose = () => { status('Зв\'язок загубився, підключаюся знову…'); setTimeout(connect, 2000); };
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.type === 'state') { clockOffset = m.serverTime - Date.now(); applyState(m.state); if (m.by) status(`${m.by}: ${label(m.action)}`); }
    if (m.type === 'presence') renderFriends(m.users);
    if (m.type === 'chat') addMsg(m);
  };
}
const send = (m) => ws && ws.readyState === 1 && ws.send(JSON.stringify(m));
const label = (a) => ({ load: 'увімкнув(-ла) новий трек', play: 'грає ▶', pause: 'пауза ⏸', seek: 'перемотав(-ла)' }[a] || a);
const status = (t) => { $('status').textContent = t; };

// Де має бути трек «зараз», з урахуванням часу, що минув
function expectedPosition() {
  if (!roomState) return 0;
  const elapsed = roomState.playing ? (Date.now() + clockOffset - roomState.updatedAt) : 0;
  return Math.max(0, roomState.position + elapsed);
}
const quiet = (ms = 1500) => { suppressUntil = Date.now() + ms; };

// ---------- Плеєр SoundCloud ----------
function loadTrack(url, then) {
  currentUrl = url;
  const opts = { auto_play: false, visual: true, show_comments: false, hide_related: true };
  if (!widget) {
    const iframe = document.createElement('iframe');
    iframe.allow = 'autoplay';
    iframe.src = 'https://w.soundcloud.com/player/?' + new URLSearchParams({ url, ...opts });
    $('playerBox').innerHTML = ''; $('playerBox').appendChild(iframe);
    widget = SC.Widget(iframe);
    bindWidget();
    widget.bind(SC.Widget.Events.READY, () => then && then());
  } else {
    widget.load(url, { ...opts, callback: () => then && then() });
  }
}

function bindWidget() {
  const E = SC.Widget.Events;
  widget.bind(E.PLAY, () => {
    $('tapToSync').hidden = true;
    reportNowPlaying(true);
    if (Date.now() < suppressUntil) return;
    if (roomState && roomState.playing) { quiet(); widget.seekTo(expectedPosition()); return; } // просто підхоплюємо
    widget.getPosition((p) => { send({ type: 'control', action: 'play', position: p });
      roomState = { ...roomState, playing: true, position: p, updatedAt: Date.now() + clockOffset }; });
  });
  widget.bind(E.PAUSE, () => {
    reportNowPlaying(false);
    if (Date.now() < suppressUntil) return;
    widget.getPosition((p) => { send({ type: 'control', action: 'pause', position: p }); roomState = { ...roomState, playing: false, position: p, updatedAt: Date.now() + clockOffset }; });
  });
  widget.bind(E.SEEK, (e) => {
    if (Date.now() < suppressUntil) return;
    send({ type: 'control', action: 'seek', position: e.currentPosition });
    roomState = { ...roomState, position: e.currentPosition, updatedAt: Date.now() + clockOffset };
  });
}

function reportNowPlaying(playing) {
  widget.getCurrentSound((s) => s && send({ type: 'nowPlaying', track: {
    title: (s.user ? s.user.username + ' — ' : '') + s.title, url: s.permalink_url, artwork: s.artwork_url, playing } }));
}

// Застосувати стан кімнати, який прийшов від сервера
function applyState(s) {
  roomState = s;
  if (!s.url) return;
  const sync = () => {
    quiet();
    if (s.playing) {
      widget.seekTo(expectedPosition()); widget.play();
      setTimeout(() => widget.isPaused((p) => { if (p && roomState.playing) $('tapToSync').hidden = false; }), 2000);
    } else { widget.pause(); widget.seekTo(s.position); }
  };
  if (s.url !== currentUrl) loadTrack(s.url, sync); else sync();
}

// Раз на 5 секунд перевіряємо, чи не «відстали» від кімнати
setInterval(() => {
  if (!widget || !roomState || !roomState.playing || Date.now() < suppressUntil) return;
  widget.isPaused((paused) => { if (paused) return;
    widget.getPosition((p) => { if (Math.abs(p - expectedPosition()) > 2500) { quiet(); widget.seekTo(expectedPosition()); } });
  });
}, 5000);

// Телефони часто не дають вмикати звук без дотику — тоді просимо натиснути
$('tapToSync').onclick = () => { $('tapToSync').hidden = true; quiet(); widget.seekTo(expectedPosition()); widget.play();
  status('Якщо музика не пішла — натисни ▶ у самому плеєрі, ми підхопимо потрібне місце.'); };

$('loadForm').onsubmit = (e) => {
  e.preventDefault();
  const url = $('url').value.trim();
  if (!/^https:\/\/(www\.|m\.|on\.)?soundcloud\.com\//.test(url)) return status('Потрібне посилання з soundcloud.com');
  roomState = { url, playing: false, position: 0, updatedAt: Date.now() + clockOffset };
  loadTrack(url, () => status('Готово! Натисни ▶ у плеєрі — і всі в кімнаті почують.'));
  send({ type: 'control', action: 'load', url });
  $('url').value = '';
};

// ---------- Друзі та чат ----------
function renderFriends(users) {
  $('friends').innerHTML = '';
  for (const u of users) {
    const li = document.createElement('li');
    const art = u.track && u.track.artwork ? Object.assign(document.createElement('img'), { src: u.track.artwork }) : Object.assign(document.createElement('div'), { className: 'ph', textContent: '🎵' });
    const info = document.createElement('div');
    const who = document.createElement('div'); who.innerHTML = '<span class="dot"></span>'; who.append(u.name + (u.room === room ? ' (тут)' : ` · кімната ${u.room}`));
    const what = document.createElement('div'); what.className = 'small muted';
    if (u.track) { const a = Object.assign(document.createElement('a'), { href: u.track.url, target: '_blank', textContent: u.track.title }); what.append(u.track.playing ? '▶ ' : '⏸ ', a); }
    else what.textContent = 'нічого не слухає';
    info.append(who, what); li.append(art, info); $('friends').appendChild(li);
  }
}
function addMsg(m) {
  const li = document.createElement('li');
  if (m.system) { li.className = 'sys'; li.textContent = m.text; }
  else { const b = document.createElement('b'); b.textContent = m.name + ': '; li.append(b, m.text); }
  $('messages').appendChild(li); $('messages').scrollTop = 1e9;
}
$('chatForm').onsubmit = (e) => { e.preventDefault(); const t = $('chatText').value.trim(); if (t) { send({ type: 'chat', text: t }); $('chatText').value = ''; } };
