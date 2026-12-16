// Listen Together — логіка в браузері.
const $ = (id) => document.getElementById(id);
let ws, widget, loadedId = null, readyId = null, room, name, me = { id: null, isOwner: false };
let roomState = null, clockOffset = 0, suppressUntil = 0, duration = 0, dragging = false, lastUsers = [], lastStatus = null;
const clientId = localStorage.getItem('lt-client') || (() => { const k = crypto.randomUUID(); localStorage.setItem('lt-client', k); return k; })();

if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js');

// ---------- Мова ----------
for (const [code, d] of Object.entries(I18N)) $('lang').append(new Option(d.name, code, false, code === LANG));
$('lang').onchange = () => { LANG = $('lang').value; localStorage.setItem('lt-lang', LANG); applyI18n(); renderRoom(); renderFriends(lastUsers); $('messages').innerHTML = ''; chatLog.forEach(m => addMsg(m, true)); if (lastStatus) status(...lastStatus); };
applyI18n();

// ---------- Вхід ----------
const pathRoom = location.pathname.startsWith('/room/') ? decodeURIComponent(location.pathname.slice(6)) : '';
$('room').value = pathRoom || localStorage.getItem('lt-room') || '';
$('name').value = localStorage.getItem('lt-name') || '';
$('joinBtn').onclick = () => {
  name = $('name').value.trim() || 'Guest';
  room = $('room').value.trim().toLowerCase().replace(/[^a-z0-9-]/g, '') || 'lobby';
  localStorage.setItem('lt-name', name); localStorage.setItem('lt-room', room);
  history.replaceState(null, '', '/room/' + room);
  $('join').hidden = true; $('app').hidden = false; $('roomName').textContent = room;
  connect();
};
$('shareBtn').onclick = async () => {
  const link = `${location.origin}/room/${room}`;
  if (navigator.share) try { return await navigator.share({ title: 'Listen Together', url: link }); } catch {}
  await navigator.clipboard.writeText(link); status('linkCopied');
};

// ---------- Зв'язок із сервером ----------
function connect() {
  ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host);
  ws.onopen = () => { send({ type: 'hello', name, room, clientId }); status('online'); };
  ws.onclose = () => { status('reconnecting'); setTimeout(connect, 2000); };
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.type === 'welcome') { me = { id: m.you, isOwner: m.isOwner }; renderRoom(); }
    if (m.type === 'state') onState(m);
    if (m.type === 'presence') renderFriends(lastUsers = m.users);
    if (m.type === 'chat') addMsg(m);
  };
}
const send = (m) => ws && ws.readyState === 1 && ws.send(JSON.stringify(m));
function status(key, vars) { lastStatus = [key, vars]; $('status').textContent = t(key, vars); }
const can = (perm) => me.isOwner || !!(roomState && roomState.settings && roomState.settings[perm]);
const quiet = (ms = 1500) => { suppressUntil = Date.now() + ms; };
const muted = () => Date.now() < suppressUntil;

// Де має бути трек «зараз», з урахуванням часу, що минув
function expectedPosition() {
  if (!roomState) return 0;
  const elapsed = roomState.playing ? (Date.now() + clockOffset - roomState.updatedAt) : 0;
  return Math.max(0, roomState.position + elapsed);
}

function onState(m) {
  clockOffset = m.serverTime - Date.now();
  const prev = roomState; roomState = m.state;
  if (m.action && m.action !== 'unvoted') status('a_' + m.action, { name: m.byName, title: m.title });
  renderRoom();
  const mine = m.by === me.id && ['play', 'pause', 'seek'].includes(m.action);
  const changed = !prev || prev.updatedAt !== roomState.updatedAt || (prev.current && prev.current.id) !== (roomState.current && roomState.current.id);
  if (!mine && changed) syncPlayer();
}

// ---------- Плеєр SoundCloud ----------
function syncPlayer() {
  const cur = roomState.current;
  if (!cur) { if (widget) { quiet(); widget.pause(); } loadedId = readyId = null; showPlayer(false); return; }
  showPlayer(true);
  const apply = () => {
    quiet();
    if (roomState.playing) {
      widget.seekTo(expectedPosition()); widget.play();
      setTimeout(() => widget.isPaused((p) => { if (p && roomState.playing) $('tapToSync').hidden = false; }), 2000);
    } else { widget.pause(); widget.seekTo(roomState.position); }
  };
  if (cur.id !== loadedId) { const id = loadedId = cur.id; loadTrack(cur.url, () => { readyId = id; apply(); }); } else apply();
}
function showPlayer(on) {
  $('controls').hidden = !on;
  const empty = $('playerBox').querySelector('.empty'), frame = $('playerBox').querySelector('iframe');
  if (empty) empty.hidden = on; if (frame) frame.hidden = !on;
}
function loadTrack(url, then) {
  const opts = { auto_play: false, visual: false, color: '#000000', show_comments: false, hide_related: true, show_artwork: true };
  const ready = () => { widget.getDuration((d) => { duration = d; $('tDur').textContent = fmt(d); }); then && then(); };
  if (!widget) {
    const iframe = document.createElement('iframe');
    iframe.allow = 'autoplay';
    iframe.src = 'https://w.soundcloud.com/player/?' + new URLSearchParams({ url, ...opts });
    $('playerBox').appendChild(iframe);
    widget = SC.Widget(iframe);
    bindWidget();
    widget.bind(SC.Widget.Events.READY, ready);
  } else widget.load(url, { ...opts, callback: ready });
}

function bindWidget() {
  const E = SC.Widget.Events;
  widget.bind(E.PLAY, () => {
    $('tapToSync').hidden = true; $('playPause').textContent = t('pause'); $('playPause').dataset.i18n = 'pause';
    reportNowPlaying(true);
    widget.getDuration((d) => { duration = d; $('tDur').textContent = fmt(d); });
    if (muted()) return;
    if (roomState.playing) { quiet(); widget.seekTo(expectedPosition()); return; }  // просто підхоплюємо кімнату
    if (can('control')) widget.getPosition((p) => { send({ type: 'control', action: 'play', position: p }); localUpdate(true, p); });
    else { quiet(); widget.pause(); status('noRights'); }                           // слухач не може вмикати за всіх
  });
  widget.bind(E.PAUSE, () => {
    $('playPause').textContent = t('play'); $('playPause').dataset.i18n = 'play';
    reportNowPlaying(false);
    if (muted() || !can('control')) return;   // слухач без прав може поставити паузу лише собі
    widget.getPosition((p) => { send({ type: 'control', action: 'pause', position: p }); localUpdate(false, p); });
  });
  widget.bind(E.SEEK, (e) => {
    if (muted()) return;
    if (can('control')) { send({ type: 'control', action: 'seek', position: e.currentPosition }); localUpdate(roomState.playing, e.currentPosition); }
    else { quiet(); widget.seekTo(roomState.playing ? expectedPosition() : roomState.position); status('noRights'); }
  });
  widget.bind(E.PLAY_PROGRESS, (e) => {
    $('tCur').textContent = fmt(e.currentPosition);
    if (!dragging && duration) $('seek').value = Math.round(e.currentPosition / duration * 1000);
  });
  widget.bind(E.FINISH, () => {
    // Для плейлиста чекаємо, поки закінчиться останній трек
    widget.getSounds((list) => widget.getCurrentSoundIndex((i) => {
      // шлемо id треку, що грав саме в нас: так запізнілий друг не пропустить наступний трек
      if ((!list || i >= list.length - 1) && readyId) send({ type: 'ended', id: readyId });
    }));
  });
}
function localUpdate(playing, position) { roomState = { ...roomState, playing, position, updatedAt: Date.now() + clockOffset }; }
function reportNowPlaying(playing) {
  widget.getCurrentSound((s) => s && send({ type: 'nowPlaying', track: {
    title: (s.user ? s.user.username + ' — ' : '') + s.title, url: s.permalink_url, artwork: s.artwork_url, playing } }));
}
const fmt = (ms) => { const s = Math.floor(ms / 1000); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };

// Раз на 5 секунд перевіряємо, чи не «відстали» від кімнати
setInterval(() => {
  if (!widget || !roomState || !roomState.playing || muted()) return;
  widget.isPaused((paused) => { if (paused) return;
    widget.getPosition((p) => { if (Math.abs(p - expectedPosition()) > 2500) { quiet(); widget.seekTo(expectedPosition()); } });
  });
}, 5000);

// ---------- Кнопки ----------
$('tapToSync').onclick = () => { $('tapToSync').hidden = true; quiet(); widget.seekTo(expectedPosition()); widget.play(); status('pressPlay'); };
$('playPause').onclick = () => widget && widget.isPaused((p) => p ? widget.play() : widget.pause());
const jump = (d) => widget && widget.getPosition((p) => widget.seekTo(Math.max(0, Math.min(duration || Infinity, p + d))));
$('back').onclick = () => jump(-15000);
$('fwd').onclick = () => jump(15000);
$('seek').oninput = () => { dragging = true; $('tCur').textContent = fmt($('seek').value / 1000 * duration); };
$('seek').onchange = () => { dragging = false; if (widget && duration) widget.seekTo($('seek').value / 1000 * duration); };
$('skipNow').onclick = () => send({ type: 'skip' });
$('skipBtn').onclick = () => send({ type: 'voteSkip' });
document.querySelectorAll('[data-perm]').forEach(cb => cb.onchange = () => send({ type: 'settings', settings: { [cb.dataset.perm]: cb.checked } }));
$('addForm').onsubmit = (e) => {
  e.preventDefault();
  const url = $('url').value.trim();
  if (!/^https:\/\/(www\.|m\.|on\.)?soundcloud\.com\/\S+$/.test(url)) return status('badUrl');
  send({ type: 'add', url }); $('url').value = '';
};

// ---------- Відображення кімнати ----------
function renderRoom() {
  if (!roomState) return;
  const s = roomState, cur = s.current;
  $('ownerLine').textContent = me.isOwner ? t('youOwner') : (s.ownerName ? t('ownerIs', { name: s.ownerName }) : '');
  $('settingsCard').hidden = !me.isOwner;
  document.querySelectorAll('[data-perm]').forEach(cb => { cb.checked = !!s.settings[cb.dataset.perm]; });
  $('addForm').hidden = !can('add');
  $('nowTitle').textContent = cur ? cur.title : '';
  for (const id of ['playPause', 'back', 'fwd', 'seek']) { $(id).disabled = !can('control'); $(id).title = can('control') ? '' : t('noRights'); }
  $('skipNow').hidden = !can('skip');
  $('skipBtn').hidden = can('skip') || !can('vote');
  const voted = s.votes.includes(me.id);
  $('skipBtn').textContent = t(voted ? 'unskip' : 'skip'); $('skipBtn').classList.toggle('on', voted);
  $('votes').textContent = s.settings.vote && cur ? t('votes', { n: s.votes.length, need: s.needed }) : '';
  $('queue').innerHTML = '';
  if (!s.queue.length) $('queue').innerHTML = `<li class="muted">${t('queueEmpty')}</li>`;
  s.queue.forEach((it, i) => {
    const li = document.createElement('li'), txt = document.createElement('span');
    txt.append(`${i + 1}. ${it.title} `); const by = document.createElement('span'); by.className = 'muted small'; by.textContent = t('addedBy', { name: it.by }); txt.append(by);
    li.append(txt);
    if (me.isOwner) { const b = document.createElement('button'); b.className = 'ghost'; b.textContent = t('remove'); b.onclick = () => send({ type: 'removeQueued', id: it.id }); li.append(b); }
    $('queue').append(li);
  });
}

// ---------- Друзі та чат ----------
function renderFriends(users) {
  $('friends').innerHTML = '';
  for (const u of users) {
    const li = document.createElement('li');
    const art = u.track && u.track.artwork ? Object.assign(document.createElement('img'), { src: u.track.artwork, alt: '' }) : Object.assign(document.createElement('div'), { className: 'ph', textContent: '♪' });
    const info = document.createElement('div');
    const who = document.createElement('div'); who.innerHTML = '<span class="dot"></span>';
    who.append(u.name + ' · ' + (u.room === room ? t('here') : t('inRoom', { room: u.room })));
    if (u.room === room && roomState && u.name === roomState.ownerName) { const tag = document.createElement('span'); tag.className = 'tag'; tag.textContent = t('owner'); who.append(tag); }
    const what = document.createElement('div'); what.className = 'small muted';
    if (u.track) { const a = Object.assign(document.createElement('a'), { href: u.track.url, target: '_blank', rel: 'noopener', textContent: u.track.title }); what.append(u.track.playing ? '▶ ' : '❚❚ ', a); }
    else what.textContent = t('nothing');
    info.append(who, what); li.append(art, info); $('friends').appendChild(li);
  }
}
const chatLog = [];
function addMsg(m, redraw) {
  if (!redraw) chatLog.push(m);
  const li = document.createElement('li');
  if (m.system) { li.className = 'sys'; li.textContent = t(m.system, { name: m.name }); }
  else { const b = document.createElement('b'); b.textContent = m.name + ': '; li.append(b, m.text); }
  $('messages').appendChild(li); $('messages').scrollTop = 1e9;
}
$('chatForm').onsubmit = (e) => { e.preventDefault(); const v = $('chatText').value.trim(); if (v) { send({ type: 'chat', text: v }); $('chatText').value = ''; } };
