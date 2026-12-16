// Listen Together — логіка в браузері.
const $ = (id) => document.getElementById(id);
let ws, widget, loadedId = null, readyId = null;
let me = null, isOwner = false, token = localStorage.getItem('lt-token');
let phoneName = null, currentRoom = null, friends = [], myRoomsList = [], statuses = {}, viewed = null;
let lastServerKey = null, roomState = null, clockOffset = 0, suppressUntil = 0, duration = 0, dragging = false, lastStatus = null;

// ---------- Service worker і оновлення ----------
// Після викладення нової версії браузер помічає новий sw.js. Якщо людина не в кімнаті — тихо перезавантажуємо,
// а якщо слухає музику — показуємо смужку «Є нова версія», щоб не обривати трек.
if ('serviceWorker' in navigator) {
  const hadController = !!navigator.serviceWorker.controller;
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloading) return;
    if (currentRoom) { $('updateBar').hidden = false; return; }
    reloading = true; location.reload();
  });
  navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).then(reg => {
    const check = () => reg.update().catch(() => {});
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
    setInterval(check, 30 * 60 * 1000);
  }).catch(e => console.warn('SW', e));
}

// ---------- Пропозиція встановити застосунок ----------
// Android і Chrome на комп'ютері: браузер дає подію beforeinstallprompt. Ми не блокуємо його власну пропозицію,
// а ще показуємо кнопку «Встановити застосунок», яка відкриває той самий системний діалог.
// iPhone: такої події немає, показуємо підказку «Поділитися → На початковий екран».
let installEvent = null, installMode = null;
const isStandalone = () => matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: minimal-ui)').matches || navigator.standalone === true;
const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const installDismissed = () => Date.now() - (+localStorage.getItem('lt-install-dismissed') || 0) < 7 * 864e5;   // смужку не показуємо тиждень після «✕»
let appInstalled = isStandalone();
function hideInstall() { $('installBar').hidden = true; $('installHome').hidden = true; }
function showInstall(mode) {
  if (appInstalled || isStandalone()) return hideInstall();
  installMode = mode;
  $('installHome').hidden = mode !== 'prompt';            // кнопка на головній є завжди, поки можна встановити
  if (installDismissed()) return;
  $('installBar').hidden = false; $('installBtn').hidden = mode === 'ios';
  $('installText').textContent = t(mode === 'ios' ? 'installIos' : 'installText');
}
window.addEventListener('beforeinstallprompt', (e) => { installEvent = e; showInstall('prompt'); });
window.addEventListener('appinstalled', () => { appInstalled = true; installEvent = null; hideInstall(); });
matchMedia('(display-mode: standalone)').addEventListener('change', (e) => { if (e.matches) { appInstalled = true; hideInstall(); } });
async function doInstall() {
  if (!installEvent) return;
  const ev = installEvent; installEvent = null;
  await ev.prompt();                                       // системний діалог Chrome / Android
  const r = await ev.userChoice;
  hideInstall();
  if (r.outcome === 'accepted') appInstalled = true; else localStorage.setItem('lt-install-dismissed', Date.now());
}
$('installBtn').onclick = doInstall; $('installHomeBtn').onclick = doInstall;
$('installClose').onclick = () => { $('installBar').hidden = true; localStorage.setItem('lt-install-dismissed', Date.now()); };
$('updateBtn').onclick = () => location.reload();
// Якщо застосунок уже встановлений, а сайт відкрили у вкладці — Chrome сам не дає beforeinstallprompt; додатково перевіряємо.
if (navigator.getInstalledRelatedApps) navigator.getInstalledRelatedApps().then(apps => { if (apps.length) { appInstalled = true; hideInstall(); } }).catch(() => {});
if (isIos() && !isStandalone()) setTimeout(() => showInstall('ios'), 1500);

// ---------- Мова ----------
for (const [code, d] of Object.entries(I18N)) $('lang').append(new Option(d.name, code, false, code === LANG));
$('lang').onchange = () => { LANG = $('lang').value; localStorage.setItem('lt-lang', LANG); applyI18n(); redrawAll(); };
// ---------- Тема ----------
const THEMES = ['bw', 'neon', 'soft', 'vinyl'];
function fillThemes() {
  const cur = document.documentElement.dataset.theme || 'bw';
  $('theme').innerHTML = '';
  for (const th of THEMES) $('theme').append(new Option(t('theme' + th[0].toUpperCase() + th.slice(1)), th, false, th === cur));
  $('theme').title = t('themeLabel');
}
$('theme').onchange = () => {
  const th = $('theme').value;
  if (th === 'bw') { delete document.documentElement.dataset.theme; localStorage.removeItem('lt-theme'); }
  else { document.documentElement.dataset.theme = th; localStorage.setItem('lt-theme', th); }
};
fillThemes();
applyI18n();
function redrawAll() {
  fillThemes();
  renderHome(); renderRoom(); renderMembers();
  $('messages').innerHTML = ''; chatLog.forEach(m => addMsg(m, true));
  if (lastStatus) status(...lastStatus);
  if (installMode && !$('installBar').hidden) $('installText').textContent = t(installMode === 'ios' ? 'installIos' : 'installText');
  $('authBtn').textContent = t(regMode ? 'register' : 'login');
}

// ---------- Екрани ----------
function show(screen) { for (const id of ['auth', 'home', 'app', 'ext', 'android']) $(id).hidden = id !== screen; }
async function apiCall(method, url, body) {
  const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const data = await r.json().catch(() => ({ error: 'server' }));
  if (r.status === 401 && data.error === 'notLoggedIn') { signOut(); throw data; }
  if (!r.ok) throw data;
  return data;
}
const errText = (e) => t('err_' + ((e && e.error) || 'server'));

// ---------- Реєстрація і вхід ----------
let regMode = false;
function setMode(reg) {
  regMode = reg;
  $('tabLogin').className = reg ? 'ghost' : 'on'; $('tabRegister').className = reg ? 'on' : 'ghost';
  $('idHint').hidden = !reg; $('aEmailRow').hidden = !reg;
  $('aLoginLabel').textContent = t(reg ? 'loginName' : 'loginOrEmail'); $('aLoginLabel').dataset.i18n = reg ? 'loginName' : 'loginOrEmail';
  $('aLogin').maxLength = reg ? 20 : 254;
  $('authForm').hidden = false; $('codeForm').hidden = true;
  $('aPw').autocomplete = reg ? 'new-password' : 'current-password';
  $('authBtn').textContent = t(reg ? 'register' : 'login'); $('authErr').textContent = '';
}
$('tabLogin').onclick = () => setMode(false);
$('tabRegister').onclick = () => setMode(true);
$('authForm').onsubmit = async (e) => {
  e.preventDefault(); $('authErr').textContent = '';
  const body = { login: $('aLogin').value.trim(), password: $('aPw').value, lang: LANG };
  if (regMode) body.email = $('aEmail').value.trim();
  try {
    const r = await apiCall('POST', regMode ? '/api/register' : '/api/login', body);
    if (r.needCode) return askCode(r.email);
    loggedIn(r.token);
  } catch (err) { $('authErr').textContent = errText(err); }
};
// Підтвердження пошти кодом із листа
let codeEmail = null;
function askCode(email) {
  codeEmail = email; $('authForm').hidden = true; $('codeForm').hidden = false;
  $('codeInfo').textContent = t('codeSent', { email }); $('aCode').value = ''; $('codeErr').textContent = ''; $('aCode').focus();
}
$('codeForm').onsubmit = async (e) => {
  e.preventDefault(); $('codeErr').textContent = '';
  try { loggedIn((await apiCall('POST', '/api/verify', { email: codeEmail, code: $('aCode').value })).token); }
  catch (err) { $('codeErr').textContent = errText(err); }
};
$('resendBtn').onclick = async () => {
  $('codeErr').textContent = '';
  try { await apiCall('POST', '/api/resend', { email: codeEmail, lang: LANG }); $('codeErr').textContent = t('codeResent'); }
  catch (err) { $('codeErr').textContent = errText(err); }
};
$('codeBack').onclick = () => setMode(regMode);
async function loggedIn(newToken) { token = newToken; localStorage.setItem('lt-token', token); $('aPw').value = ''; await boot(); }
function signOut() {
  token = null; me = null; localStorage.removeItem('lt-token');
  if (ws) { ws.onclose = null; ws.close(); ws = null; }
  dropPlayer(); currentRoom = null; history.replaceState(null, '', '/'); show('auth'); setMode(false);
}
$('copyId').onclick = async () => { try { await navigator.clipboard.writeText(me.id); } catch {} $('copyId').textContent = '✓'; setTimeout(() => { $('copyId').textContent = t('copy'); }, 1500); };
$('logoutBtn').onclick = async () => { try { await apiCall('POST', '/api/logout'); } catch {} signOut(); };

// ---------- Запуск ----------
async function boot() {
  if (!token) { show('auth'); setMode(false); return; }
  try {
    const r = await apiCall('GET', '/api/me');
    me = r.user; friends = r.friends; myRoomsList = r.rooms; phoneName = r.listenbrainz;
  } catch { return; }
  connect();
  const m = location.pathname.match(/^\/room\/(\d{6})$/);
  if (m) enterRoom(m[1], true); else if (location.pathname === '/extension') show('ext'); else if (location.pathname === '/android') show('android'); else goHome(true);
  setTimeout(renderHome, 1500);   // розширення ставить позначку трохи пізніше за завантаження сторінки
}
window.addEventListener('popstate', () => {
  if (!me) return;
  const m = location.pathname.match(/^\/room\/(\d{6})$/);
  if (m) enterRoom(m[1], true); else if (location.pathname === '/extension') show('ext'); else if (location.pathname === '/android') show('android'); else goHome(true);
  setTimeout(renderHome, 1500);   // розширення ставить позначку трохи пізніше за завантаження сторінки
});

// ---------- Головна ----------
function goHome(noPush) {
  if (currentRoom) { send({ type: 'leave' }); currentRoom = null; dropPlayer(); }
  if (!noPush) history.pushState(null, '', '/'); else history.replaceState(null, '', '/');
  show('home'); renderHome();
}
$('backBtn').onclick = () => goHome();
$('createForm').onsubmit = async (e) => {
  e.preventDefault();
  try {
    const r = await apiCall('POST', '/api/rooms', { name: $('newRoomName').value.trim() });
    $('newRoomName').value = ''; myRoomsList.unshift({ id: r.room.id, name: r.room.name }); enterRoom(r.room.id);
  } catch (err) { $('joinErr').textContent = errText(err); }
};
$('joinForm').onsubmit = async (e) => {
  e.preventDefault(); $('joinErr').textContent = '';
  const id = $('joinId').value.replace(/\D/g, '');
  try { await apiCall('GET', '/api/rooms/' + encodeURIComponent(id)); $('joinId').value = ''; enterRoom(id); }
  catch (err) { $('joinErr').textContent = errText(err.error === 'notFound' ? { error: 'noRoom' } : err); }
};
$('findForm').onsubmit = async (e) => {
  e.preventDefault(); $('findErr').textContent = ''; viewed = null; renderHome();
  const id = $('findId').value.replace(/\D/g, '');
  try { const r = await apiCall('GET', '/api/users/' + encodeURIComponent(id)); viewed = r.user; sendWatch(); renderHome(); }
  catch (err) { $('findErr').textContent = errText(err.error === 'notFound' ? { error: 'noUser' } : err); }
};
async function addFriend(id) { try { friends = (await apiCall('POST', '/api/friends', { id })).friends; sendWatch(); renderHome(); } catch (err) { $('findErr').textContent = errText(err); } }
async function removeFriend(id) { friends = (await apiCall('DELETE', '/api/friends/' + id)).friends; sendWatch(); renderHome(); }
const sendWatch = () => send({ type: 'watch', ids: [...friends.map(f => f.id), ...(viewed ? [viewed.id] : [])] });

function statusLine(st) {
  if (!st || !st.online) return t('offline');
  if (st.source === 'phone' && st.track) return st.room ? t('onPhone') + ' · ' + t('inRoomNamed', { room: st.room.name }) : t('onPhone');
  if (st.source === 'soundcloud' && st.track) return st.room ? t('onSoundCloud') + ' · ' + t('inRoomNamed', { room: st.room.name }) : t('onSoundCloud');
  return st.room ? t('inRoomNamed', { room: st.room.name }) : t('onlineNoRoom');
}
function personRow(u, st, actions) {
  const li = document.createElement('li');
  const art = st && st.track && st.track.artwork ? Object.assign(document.createElement('img'), { src: st.track.artwork, alt: '' }) : Object.assign(document.createElement('div'), { className: 'ph', textContent: '♪' });
  const info = document.createElement('div'); info.className = 'info';
  const who = document.createElement('div'); who.innerHTML = `<span class="dot${st && st.online ? '' : ' off'}"></span>`;
  who.append(u.name + ' '); const at = document.createElement('span'); at.className = 'muted small mono'; at.textContent = 'ID ' + u.id; who.append(at);
  const what = document.createElement('div'); what.className = 'small muted';
  if (st && st.track) { const a = Object.assign(document.createElement('a'), { href: st.track.url, target: '_blank', rel: 'noopener', textContent: st.track.title }); what.append(st.track.playing ? '▶ ' : '❚❚ ', a); }
  else what.textContent = statusLine(st);
  const where = document.createElement('div'); where.className = 'small muted'; if (st && st.track) where.textContent = statusLine(st);
  info.append(who, what, where);
  const acts = document.createElement('div'); acts.className = 'acts';
  for (const [label, fn, ghost] of actions) { const b = document.createElement('button'); b.textContent = t(label); if (ghost) b.className = 'ghost'; b.onclick = fn; acts.append(b); }
  li.append(art, info, acts); return li;
}
const hasExtension = () => document.documentElement.dataset.ltExtension === '1';
$('extHowBtn').onclick = () => { history.pushState(null, '', '/extension'); show('ext'); };
$('extBack').onclick = () => goHome();
$('androidHowBtn').onclick = () => { history.pushState(null, '', '/android'); show('android'); };
$('androidBack').onclick = () => goHome();
$('lfmForm').onsubmit = async (e) => {
  e.preventDefault(); $('lfmErr').textContent = '';
  try { phoneName = (await apiCall('PUT', '/api/listenbrainz', { name: $('lfmName').value.trim() })).listenbrainz; renderHome(); }
  catch (err) { $('lfmErr').textContent = errText(err); }
};
function renderHome() {
  if (!me) return;
  $('extState').textContent = t(hasExtension() ? 'extOn' : 'extOff');
  $('lfmState').textContent = phoneName ? t('lfmOn', { name: phoneName }) : t('lfmOff');
  if (document.activeElement !== $('lfmName')) $('lfmName').value = phoneName || '';
  $('meName').textContent = me.name; $('meId').textContent = me.id;
  $('myRoomsCard').hidden = !myRoomsList.length; $('myRooms').innerHTML = '';
  for (const r of myRoomsList) {
    const li = document.createElement('li'), txt = document.createElement('span');
    txt.append(r.name + ' '); const id = document.createElement('span'); id.className = 'muted mono small'; id.textContent = r.id; txt.append(id);
    const b = document.createElement('button'); b.textContent = t('enter'); b.onclick = () => enterRoom(r.id);
    li.append(txt, b); $('myRooms').append(li);
  }
  const joinAct = (st) => st && st.room ? [['joinTo', () => enterRoom(st.room.id)]] : [];
  $('found').innerHTML = '';
  if (viewed) {
    const st = statuses[viewed.id], isFriend = friends.some(f => f.id === viewed.id);
    $('found').append(personRow(viewed, st, [...joinAct(st), ...(isFriend || viewed.id === me.id ? [] : [['addFriend', () => addFriend(viewed.id), true]])]));
  }
  $('friendList').innerHTML = '';
  if (!friends.length) $('friendList').innerHTML = `<li class="muted small">${t('noFriends')}</li>`;
  for (const f of friends) {
    const st = statuses[f.id];
    $('friendList').append(personRow(f, st, [...joinAct(st), ['removeFriend', () => removeFriend(f.id), true]]));
  }
}

// ---------- Кімната ----------
function enterRoom(id, noPush) {
  if (currentRoom !== id) { dropPlayer(); roomState = null; lastServerKey = null; chatLog.length = 0; $('messages').innerHTML = ''; $('queue').innerHTML = ''; $('friends').innerHTML = ''; status('online'); }
  currentRoom = id; isOwner = false;
  if (!noPush) history.pushState(null, '', '/room/' + id); else history.replaceState(null, '', '/room/' + id);
  $('roomIdLabel').textContent = id; $('roomName').textContent = '';
  show('app'); send({ type: 'join', room: id });
}
function dropPlayer() {
  if (widget) { try { widget.pause(); } catch {} }
  const f = $('playerBox').querySelector('iframe'); if (f) f.remove();
  widget = null; loadedId = readyId = null; showPlayer(false); $('nowTitle').textContent = ''; $('tapToSync').hidden = true;
}
$('shareBtn').onclick = async () => {
  const link = `${location.origin}/room/${currentRoom}`;
  if (navigator.share) try { return await navigator.share({ title: 'Listen Together · ID ' + currentRoom, url: link }); } catch {}
  await navigator.clipboard.writeText(link); status('linkCopied');
};

// ---------- Зв'язок із сервером ----------
function connect() {
  if (ws) { ws.onclose = null; ws.close(); }
  ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host);
  ws.onopen = () => send({ type: 'hello', token });
  ws.onclose = () => { if (me) { status('reconnecting'); setTimeout(connect, 2000); } };
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.type === 'authError') return signOut();
    if (m.type === 'welcome') { sendWatch(); if (currentRoom) send({ type: 'join', room: currentRoom }); status('online'); }
    if (m.type === 'joined') { isOwner = m.isOwner; renderRoom(); }
    if (m.type === 'joinError') { currentRoom = null; goHome(); $('joinErr').textContent = errText({ error: m.error }); }
    if (m.type === 'state' && currentRoom) onState(m);
    if (m.type === 'status') { statuses[m.id] = m.status; renderHome(); }
    if (m.type === 'chat' && currentRoom) addMsg(m);
  };
}
const send = (m) => ws && ws.readyState === 1 && ws.send(JSON.stringify(m));
function status(key, vars) { lastStatus = [key, vars]; $('status').textContent = t(key, vars); }
const can = (perm) => isOwner || !!(roomState && roomState.settings && roomState.settings[perm]);
// Кімната привʼязана до SoundCloud творця: керує лише те, що творець вмикає у себе
const linked = () => !!(roomState && roomState.linked);
const ownerHearsOwn = () => linked() && isOwner;   // творець слухає у своєму SoundCloud, тут плеєр мовчить
const canCtl = () => can('control') && !linked();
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
  renderRoom(); renderMembers();
  const mine = m.by === me.id && ['play', 'pause', 'seek'].includes(m.action);
  // Порівнюємо лише з тим, що востаннє казав сервер (а не з нашими локальними змінами)
  const key = roomState.updatedAt + ':' + (roomState.current ? roomState.current.id : '-');
  const changed = key !== lastServerKey; lastServerKey = key;
  if (!mine && changed) syncPlayer();
}

// ---------- Плеєр SoundCloud ----------
function syncPlayer() {
  const cur = roomState.current;
  if (!cur) { if (widget) { quiet(); widget.pause(); } loadedId = readyId = null; showPlayer(false); return; }
  showPlayer(true);
  const apply = () => {
    quiet();
    if (ownerHearsOwn()) { widget.pause(); widget.seekTo(expectedPosition()); return; }   // щоб не грало двічі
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
  const ready = () => { applyVolume(); widget.getDuration((d) => { duration = d; $('tDur').textContent = fmt(d); }); then && then(); };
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

// ---------- Гучність: у кожного своя, іншим не передається, запамʼятовується ----------
let volume = Math.min(100, Math.max(0, +(localStorage.getItem('lt-volume') ?? 80)));
let volBeforeMute = +(localStorage.getItem('lt-volume-prev') || 80) || 80;
function applyVolume() {
  $('volume').value = volume; $('volVal').textContent = volume + '%';
  $('volMute').textContent = volume === 0 ? '🔇' : volume < 50 ? '🔉' : '🔊';
  $('volume').style.setProperty('--vol', volume + '%');
  if (widget && widget.setVolume) widget.setVolume(volume);
}
function setVolume(v) { volume = Math.round(Math.min(100, Math.max(0, v))); localStorage.setItem('lt-volume', volume); applyVolume(); }
$('linkBtn').onclick = () => send({ type: 'link', on: !linked() });
$('volume').addEventListener('input', () => setVolume(+$('volume').value));
$('volMute').onclick = () => {
  if (volume > 0) { volBeforeMute = volume; localStorage.setItem('lt-volume-prev', volume); setVolume(0); }
  else setVolume(volBeforeMute || 80);
};
// На iPhone/iPad браузер не дозволяє сайту міняти гучність — лише кнопки телефону.
if (isIos()) { $('volume').hidden = true; $('volVal').hidden = true; $('volMute').hidden = true; $('volIos').hidden = false; }
applyVolume();

function bindWidget() {
  const E = SC.Widget.Events, w = widget;
  const on = (ev, fn) => w.bind(ev, (e) => { if (widget === w) fn(e); });   // ігноруємо події старого плеєра
  on(E.PLAY, () => {
    $('tapToSync').hidden = true; $('playPause').textContent = t('pause'); $('playPause').dataset.i18n = 'pause';
    reportNowPlaying(true);
    widget.getDuration((d) => { duration = d; $('tDur').textContent = fmt(d); });
    if (muted()) return;
    if (ownerHearsOwn()) { quiet(); widget.pause(); status('linkedNoteOwner'); return; }
    if (roomState.playing) { quiet(); widget.seekTo(expectedPosition()); return; }  // просто підхоплюємо кімнату
    if (canCtl()) widget.getPosition((p) => { send({ type: 'control', action: 'play', position: p }); localUpdate(true, p); });
    else { quiet(); widget.pause(); status('noRights'); }                           // слухач не може вмикати за всіх
  });
  on(E.PAUSE, () => {
    $('playPause').textContent = t('play'); $('playPause').dataset.i18n = 'play';
    reportNowPlaying(false);
    if (muted() || !canCtl()) return;   // слухач без прав може поставити паузу лише собі
    widget.getPosition((p) => { send({ type: 'control', action: 'pause', position: p }); localUpdate(false, p); });
  });
  on(E.SEEK, (e) => {
    if (muted()) return;
    if (canCtl()) { send({ type: 'control', action: 'seek', position: e.currentPosition }); localUpdate(roomState.playing, e.currentPosition); }
    else { quiet(); widget.seekTo(roomState.playing ? expectedPosition() : roomState.position); status('noRights'); }
  });
  on(E.PLAY_PROGRESS, (e) => {
    $('tCur').textContent = fmt(e.currentPosition);
    if (!dragging && duration) $('seek').value = Math.round(e.currentPosition / duration * 1000);
  });
  on(E.FINISH, () => {
    // Для плейлиста чекаємо, поки закінчиться останній трек
    widget.getSounds((list) => widget.getCurrentSoundIndex((i) => {
      // шлемо id треку, що грав саме в нас: так запізнілий друг не пропустить наступний трек
      if ((!list || i >= list.length - 1) && readyId) send({ type: 'ended', id: readyId });
    }));
  });
}
function localUpdate(playing, position) { roomState = { ...roomState, playing, position, updatedAt: Date.now() + clockOffset }; }
function reportNowPlaying(playing) {
  if (!widget) return;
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
  $('ownerLine').textContent = isOwner ? t('youOwner') : t('ownerIs', { name: s.room.ownerName });
  $('settingsCard').hidden = !isOwner; $('roomName').textContent = s.room.name;
  document.querySelectorAll('[data-perm]').forEach(cb => { cb.checked = !!s.settings[cb.dataset.perm]; });
  $('addForm').hidden = !can('add');
  $('nowTitle').textContent = cur ? cur.title : '';
  for (const id of ['playPause', 'back', 'fwd', 'seek']) { $(id).disabled = !canCtl(); $(id).title = canCtl() ? '' : t(linked() ? 'linkedNoCtl' : 'noRights'); }
  $('skipNow').hidden = !can('skip') || linked();
  $('skipBtn').hidden = can('skip') || !can('vote') || linked();
  $('addForm').hidden = !can('add') || linked();
  $('linkBtn').textContent = t(s.linked ? 'unlink' : 'link'); $('linkBtn').classList.toggle('ghost', !!s.linked);
  $('linkInfo').textContent = !s.linked ? '' : t(s.ownerSource === 'pc' ? 'linkedPc' : s.ownerSource === 'phone' ? 'linkedPhone' : 'linkedWait');
  $('linkedNote').hidden = !s.linked;
  $('linkedNote').textContent = s.linked ? (isOwner ? t('linkedNoteOwner') : t('linkedNote', { name: s.room.ownerName })) : '';
  const voted = s.votes.includes(me.id);
  $('skipBtn').textContent = t(voted ? 'unskip' : 'skip'); $('skipBtn').classList.toggle('on', voted);
  $('votes').textContent = s.settings.vote && cur && !s.linked ? t('votes', { n: s.votes.length, need: s.needed }) : '';
  $('queue').innerHTML = '';
  if (!s.queue.length) $('queue').innerHTML = `<li class="muted">${t('queueEmpty')}</li>`;
  s.queue.forEach((it, i) => {
    const li = document.createElement('li'), txt = document.createElement('span');
    txt.append(`${i + 1}. ${it.title} `); const by = document.createElement('span'); by.className = 'muted small'; by.textContent = t('addedBy', { name: it.by }); txt.append(by);
    li.append(txt);
    if (isOwner) { const b = document.createElement('button'); b.className = 'ghost'; b.textContent = t('remove'); b.onclick = () => send({ type: 'removeQueued', id: it.id }); li.append(b); }
    $('queue').append(li);
  });
}

// ---------- Хто в кімнаті та чат ----------
function renderMembers() {
  if (!roomState) return;
  $('friends').innerHTML = '';
  for (const u of roomState.members) {
    const st = { online: true, track: u.track };
    const li = personRow(u, st, []);
    if (u.id === roomState.room.ownerId) { const tag = document.createElement('span'); tag.className = 'tag'; tag.textContent = t('owner'); li.querySelector('.info div').append(tag); }
    const rows = li.querySelectorAll('.info > div'); rows[2].remove(); if (!u.track) rows[1].textContent = '';
    $('friends').append(li);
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

boot();
