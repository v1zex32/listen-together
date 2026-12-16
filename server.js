// Сервер: роздає сайт, API для акаунтів/кімнат/друзів і синхронізує кімнати через WebSocket.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');
const db = require('./db');
const mailer = require('./mailer');

const PORT = process.env.PORT || 3000;
const PUBLIC = path.join(__dirname, 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.zip': 'application/zip' };
const DEFAULT_SETTINGS = { control: false, add: true, vote: true, skip: false };   // що можуть звичайні слухачі
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;
const LANGS = ['uk', 'en', 'es', 'zh'];
const LOGIN = /^[\p{L}\p{N}_.-]{3,20}$/u;   // ім'я користувача: літери будь-якої мови, цифри, _ . -
const ROOM_ID = /^\d{6}$/;
const SC_URL = /^https:\/\/(www\.|m\.|on\.)?soundcloud\.com\/\S+$/;
const now = () => Date.now();

// ---------- HTTP: сторінки й API ----------
// Захист від підбору пароля і масових реєстрацій: рахуємо спроби з однієї адреси
const codeSentAt = new Map();   // userId -> коли востаннє надсилали код
const counters = { fail: new Map(), reg: new Map() };
const LIMITS = { fail: [10, 600000], reg: [20, 3600000] };   // 10 невдалих входів за 10 хв, 20 реєстрацій за годину
function recent(kind, ip) { const [, win] = LIMITS[kind]; const t = (counters[kind].get(ip) || []).filter(x => now() - x < win); counters[kind].set(ip, t); return t; }
const tooMany = (kind, ip) => recent(kind, ip).length >= LIMITS[kind][0];
const count = (kind, ip) => recent(kind, ip).push(now());
const json = (res, code, body) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(body)); };
const readBody = (req) => new Promise((ok) => { let d = ''; req.on('data', c => { d += c; if (d.length > 1e4) req.destroy(); }); req.on('end', () => { try { ok(JSON.parse(d || '{}')); } catch { ok({}); } }); });
const tokenOf = (req) => (req.headers.authorization || '').replace(/^Bearer /, '');

async function api(req, res, p) {
  const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0];
  const lang = (b) => LANGS.includes(b.lang) ? b.lang : 'uk';
  // Надсилаємо код на пошту (не частіше ніж раз на хвилину для однієї людини)
  async function sendCode(userId, email, l) {
    const last = codeSentAt.get(userId) || 0;
    if (now() - last < 60000) return 'wait';
    codeSentAt.set(userId, now());
    return (await mailer.sendCode(email, await db.newEmailCode(userId), l)) ? 'sent' : 'mailFailed';
  }
  if (req.method === 'POST' && p === '/api/register') {
    if (tooMany('reg', ip)) return json(res, 429, { error: 'tooMany' });
    const b = await readBody(req);
    const email = String(b.email || '').trim().toLowerCase(), login = String(b.login || '').trim(), pw = String(b.password || '');
    if (!EMAIL.test(email)) return json(res, 400, { error: 'badEmail' });
    if (!LOGIN.test(login)) return json(res, 400, { error: 'badLogin' });
    if (pw.length < 6) return json(res, 400, { error: 'badPassword' });
    const r = await db.createUser(email, login, pw);
    if (r.error) return json(res, 409, { error: r.error });
    count('reg', ip);
    // Поки сервіс листів не налаштований, пускаємо без підтвердження, щоб сайт не зламався
    if (!mailer.enabled() && !process.env.DEV_FAKE_MAIL) return json(res, 200, await db.verifyWithoutCode(r.user.id));
    codeSentAt.delete(r.user.id);
    const sent = await sendCode(r.user.id, email, lang(b));
    if (sent === 'mailFailed') return json(res, 502, { error: 'mailFailed' });
    return json(res, 200, { needCode: true, email });
  }
  if (req.method === 'POST' && p === '/api/verify') {
    if (tooMany('fail', ip)) return json(res, 429, { error: 'tooMany' });
    const b = await readBody(req);
    const r = await db.verifyEmailCode(String(b.email || '').trim(), String(b.code || '').replace(/\D/g, ''));
    if (r.error) { count('fail', ip); return json(res, 400, { error: r.error }); }
    return json(res, 200, r);
  }
  if (req.method === 'POST' && p === '/api/resend') {
    const b = await readBody(req);
    const u = await db.userByEmail(String(b.email || '').trim());
    if (!u || u.verified) return json(res, 200, {});   // нічого не розповідаємо про чужі пошти
    const sent = await sendCode(u.id, u.email, lang(b));
    if (sent === 'wait') return json(res, 429, { error: 'waitMinute' });
    if (sent === 'mailFailed') return json(res, 502, { error: 'mailFailed' });
    return json(res, 200, {});
  }
  if (req.method === 'POST' && p === '/api/login') {
    if (tooMany('fail', ip)) return json(res, 429, { error: 'tooMany' });
    const b = await readBody(req);
    const r = await db.login(String(b.login || '').trim(), String(b.password || ''));
    if (!r) { count('fail', ip); return json(res, 401, { error: 'wrongLogin' }); }
    if (r.error === 'notVerified') {   // пошту ще не підтвердили — надсилаємо новий код
      const sent = await sendCode(r.userId, r.email, lang(b));
      if (sent === 'mailFailed') return json(res, 502, { error: 'mailFailed' });
      return json(res, 200, { needCode: true, email: r.email });
    }
    return json(res, 200, r);
  }
  const me = await db.userByToken(tokenOf(req));
  if (!me) return json(res, 401, { error: 'notLoggedIn' });

  if (req.method === 'POST' && p === '/api/nowplaying') {   // від розширення: що людина слухає на самому SoundCloud
    const b = await readBody(req); const t = b.track;
    const ok = t && typeof t.title === 'string' && t.title.trim();
    const url = ok && SC_URL.test(String(t.url || '')) ? String(t.url).slice(0, 500) : '';
    const art = ok && /^https:\/\//.test(String(t.artwork || '')) ? String(t.artwork).slice(0, 500) : '';
    if (ok) external.set(me.id, { title: t.title.trim().slice(0, 200), url, artwork: art, playing: !!t.playing, at: now(),
      position: Number.isFinite(+t.position) && t.position !== null && t.position !== '' ? Math.max(0, +t.position) : null });
    else external.delete(me.id);
    announce(me.id);
    { const rooms = [...live.values()].filter(r => r.info.linked && r.info.owner_id === me.id);
      console.log(`розширення: user ${me.id} трек=${ok ? 'так' : 'ні'} посилання=${url ? 'так' : 'НЕМАЄ'} позиція=${t && t.position != null ? Math.round(t.position / 1000) + 'с' : 'немає'} грає=${!!(t && t.playing)} привʼязаних кімнат=${rooms.length} людей у них=${rooms.reduce((n, r) => n + inRoom(r.info.id).length, 0)}`); }
    if (ok) followOwner(me.id, { title: t.title.trim().slice(0, 200), url, playing: !!t.playing,
      position: Number.isFinite(+t.position) && t.position !== null && t.position !== '' ? Math.max(0, +t.position) : null }, 'pc');
    return json(res, 200, {});
  }
  if (req.method === 'PUT' && p === '/api/listenbrainz') {   // ім'я на ListenBrainz, звідки брати трек із телефону
    const b = await readBody(req); const name = String(b.name || '').trim();
    if (name && !LB_NAME.test(name)) return json(res, 400, { error: 'badPhoneName' });
    if (name) {
      const r = await lbPlayingNow(name);
      if (r === 'missing') return json(res, 404, { error: 'noPhoneUser' });
    }
    await db.setListenbrainz(me.id, name || null);
    if (!name) { phoneNow.delete(me.id); announce(me.id); } else pollPhones([{ id: me.id, listenbrainz: name }]);
    return json(res, 200, { listenbrainz: name || null });
  }
  if (req.method === 'POST' && p === '/api/logout') { await db.logout(tokenOf(req)); return json(res, 200, {}); }
  if (req.method === 'GET' && p === '/api/me') return json(res, 200, { user: me, friends: await db.friendsOf(me.id), rooms: await db.myRooms(me.id),
    listenbrainz: await db.getListenbrainz(me.id) });
  let m;
  if (req.method === 'GET' && (m = p.match(/^\/api\/users\/(\d+)$/))) {
    const u = await db.getUser(m[1]); return u ? json(res, 200, { user: u }) : json(res, 404, { error: 'noUser' });
  }
  if (req.method === 'POST' && p === '/api/friends') {
    const b = await readBody(req); const id = String(b.id || '').replace(/\D/g, '');
    if (id === me.id) return json(res, 400, { error: 'self' });
    if (!(await db.getUser(id))) return json(res, 404, { error: 'noUser' });
    await db.addFriend(me.id, id); return json(res, 200, { friends: await db.friendsOf(me.id) });
  }
  if (req.method === 'DELETE' && (m = p.match(/^\/api\/friends\/(\d+)$/))) {
    await db.removeFriend(me.id, m[1]); return json(res, 200, { friends: await db.friendsOf(me.id) });
  }
  if (req.method === 'POST' && p === '/api/rooms') {
    const b = await readBody(req);
    const name = String(b.name || '').trim().slice(0, 40) || `${me.name}`;
    return json(res, 200, { room: await db.createRoom(name, me.id, DEFAULT_SETTINGS) });
  }
  if (req.method === 'GET' && (m = p.match(/^\/api\/rooms\/(\d+)$/))) {
    const r = await db.getRoom(m[1]); return r ? json(res, 200, { room: { id: r.id, name: r.name, ownerName: r.owner_name } }) : json(res, 404, { error: 'noRoom' });
  }
  return json(res, 404, { error: 'notFound' });
}

const VERSION = (process.env.RENDER_GIT_COMMIT || String(Date.now())).slice(0, 12);
const server = http.createServer(async (req, res) => {
  // На Render сайт іде через HTTPS-проксі; якщо хтось відкрив http:// — перекидаємо на https://
  if (req.headers['x-forwarded-proto'] === 'http') { res.writeHead(301, { Location: 'https://' + req.headers.host + req.url }); return res.end(); }
  if (req.headers['x-forwarded-proto'] === 'https') res.setHeader('Strict-Transport-Security', 'max-age=31536000');
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p.startsWith('/api/')) {
    try { return await api(req, res, p); } catch (e) { console.error(e); return json(res, 500, { error: 'server' }); }
  }
  if (p === '/' || p === '/extension' || p === '/android' || p.startsWith('/room/')) p = '/index.html';
  const file = path.normalize(path.join(PUBLIC, p));
  if (!file.startsWith(PUBLIC)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    const headers = { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' };
    if (p === '/manifest.json') headers['Content-Type'] = 'application/manifest+json';
    if (p === '/sw.js') { data = data.toString().replace('__VERSION__', VERSION); headers['Cache-Control'] = 'no-store'; }
    res.writeHead(200, headers);
    res.end(data);
  });
});

// ---------- WebSocket: кімнати, статуси ----------
const wss = new WebSocketServer({ server });
const conns = new Map();   // ws -> { user:{id,name}, room:id|null, track, watch:Set }
const live = new Map();    // roomId -> { info, current, queue, playing, position, updatedAt, votes }
let nextItem = 1;
const external = new Map();  // userId -> трек із SoundCloud (від розширення) і коли він прийшов
const EXTERNAL_TTL = 90000;   // розширення нагадує кожні 30 с; якщо 90 с тиші — вважаємо, що людина вже не слухає
const phoneNow = new Map();  // userId -> трек, який ListenBrainz показує як «зараз грає» (скробблер на телефоні)
setInterval(() => db.cleanupUnverified().catch(() => {}), 3600000);   // раз на годину прибираємо незавершені реєстрації
setInterval(() => {
  for (const map of [external, phoneNow]) for (const [id, t] of map) if (now() - t.at > EXTERNAL_TTL) { map.delete(id); announce(id); }
}, 15000);

// ---------- ListenBrainz: що людина слухає на телефоні (відкритий API, ключ не потрібен) ----------
const LB_API = process.env.LISTENBRAINZ_API_URL || 'https://api.listenbrainz.org';
const LB_NAME = /^[^\/?#\s][^\/?#]{0,63}$/;
// Повертає трек, null (нічого не грає), 'missing' (немає такої людини) або undefined (сервіс не відповів)
async function lbPlayingNow(name) {
  try {
    const r = await fetch(`${LB_API}/1/user/${encodeURIComponent(name)}/playing-now`, { headers: { 'User-Agent': 'ListenTogether/0.1' }, signal: AbortSignal.timeout(5000) });
    if (r.status === 404) return 'missing';
    if (!r.ok) return undefined;
    const j = await r.json();
    const l = j && j.payload && j.payload.listens && j.payload.listens[0];
    if (!l || !l.track_metadata || !l.track_metadata.track_name) return null;
    const md = l.track_metadata, info = md.additional_info || {};
    const url = [info.origin_url, info.recording_url].find(u => /^https:\/\//.test(u || '')) || '';
    const mbid = info.release_mbid || (md.mbid_mapping && md.mbid_mapping.release_mbid);
    return { title: (md.artist_name ? md.artist_name + ' — ' : '') + md.track_name, url: url.slice(0, 500),
      artwork: /^[0-9a-f-]{36}$/.test(mbid || '') ? `https://coverartarchive.org/release/${mbid}/front-250` : '' };
  } catch { return undefined; }
}
async function pollPhones(rows) {
  for (const { id, listenbrainz } of rows) {
    const tr = await lbPlayingNow(listenbrainz);
    if (tr === undefined) continue;   // сервіс не відповів — нічого не змінюємо
    const before = phoneNow.has(id) ? phoneNow.get(id).title : null;
    if (tr && tr !== 'missing') phoneNow.set(id, { ...tr, playing: true, at: now() }); else phoneNow.delete(id);
    if ((phoneNow.has(id) ? phoneNow.get(id).title : null) !== before) {
      announce(id);
      if (phoneNow.has(id)) followOwner(id, { ...phoneNow.get(id), position: null, playing: true }, 'phone', true);
    }
  }
}
// Раз на 30 секунд перевіряємо тих, за ким зараз хтось стежить (друзі онлайн), щоб не смикати сервіс даремно
setInterval(async () => {
  const watched = new Set(); for (const c of conns.values()) for (const id of c.watch) watched.add(id);
  for (const s of live.values()) if (s.info.linked && inRoom(s.info.id).length) watched.add(String(s.info.owner_id));
  if (watched.size) pollPhones(await db.listenbrainzOf([...watched]).catch(() => []));
}, 30000);

const send = (ws, msg) => ws.readyState === 1 && ws.send(JSON.stringify(msg));
const inRoom = (roomId) => [...conns.entries()].filter(([, c]) => c.room === roomId);
const uniqueMembers = (roomId) => [...new Map(inRoom(roomId).map(([, c]) => [c.user.id, c.user])).values()];
const needed = (roomId) => Math.floor(uniqueMembers(roomId).length / 2) + 1;   // більшість людей
const can = (c, perm) => { const r = live.get(c.room); return !!r && (r.info.owner_id === c.user.id || !!r.info.settings[perm]); };

function publicState(roomId) {
  const s = live.get(roomId);
  return { room: { id: s.info.id, name: s.info.name, ownerId: s.info.owner_id, ownerName: s.info.owner_name },
    current: s.current, queue: s.queue, playing: s.playing, position: s.position, updatedAt: s.updatedAt,
    votes: [...s.votes], needed: needed(roomId), settings: s.info.settings, linked: !!s.info.linked, ownerSource: linkedSource(s),
    members: uniqueMembers(roomId).map(u => ({ ...u, track: statusOf(u.id).track })) };
}
const pushState = (roomId, extra = {}) => { if (!live.has(roomId)) return; const st = publicState(roomId); for (const [ws] of inRoom(roomId)) send(ws, { type: 'state', state: st, serverTime: now(), ...extra }); };

// Статус людини: онлайн чи ні, в якій кімнаті і що грає (кімната, розширення або телефон)
function statusOf(userId) {
  const mine = [...conns.values()].filter(c => c.user.id === userId);
  const ext = external.get(userId);
  const phone = phoneNow.get(userId);
  const extTrack = ext ? { title: ext.title, url: ext.url, artwork: ext.artwork, playing: ext.playing } : null;
  const phoneTrack = phone ? { title: phone.title, url: phone.url, artwork: phone.artwork, playing: true } : null;
  if (!mine.length) {
    if (ext && (ext.playing || !phone)) return { online: true, room: null, track: extTrack, source: 'soundcloud' };
    if (phone) return { online: true, room: null, track: phoneTrack, source: 'phone' };
    return ext ? { online: true, room: null, track: extTrack, source: 'soundcloud' } : { online: false };
  }
  const best = mine.find(c => c.track && c.track.playing) || mine.find(c => c.room) || mine[0];
  const r = best.room && live.get(best.room);
  const room = r ? { id: r.info.id, name: r.info.name } : null;
  // Що грає в нашій кімнаті — важливіше; інакше показуємо SoundCloud
  if (best.track && best.track.playing) return { online: true, room, track: best.track, source: 'room' };
  if (ext && (ext.playing || !best.track)) return { online: true, room, track: extTrack, source: 'soundcloud' };
  if (phone) return { online: true, room, track: phoneTrack, source: 'phone' };
  return { online: true, room, track: best.track || null, source: 'room' };
}
function announce(userId) {
  const st = statusOf(userId);
  for (const [ws, c] of conns) if (c.watch.has(userId)) send(ws, { type: 'status', id: userId, status: st });
}

async function titleFor(url) {   // назва треку через відкритий oEmbed SoundCloud (ключ не потрібен)
  try {
    const r = await fetch('https://soundcloud.com/oembed?format=json&url=' + encodeURIComponent(url), { signal: AbortSignal.timeout(4000) });
    if (r.ok) return (await r.json()).title;
  } catch {}
  return decodeURIComponent(new URL(url).pathname.split('/').filter(Boolean).join(' / '));
}
// ---------- Кімната, привʼязана до SoundCloud творця ----------
// Творець вмикає трек на soundcloud.com (розширення на ПК) або на телефоні (ListenBrainz) — і цей трек грає всім у кімнаті.
const normUrl = (u) => String(u || '').toLowerCase().replace(/[?#].*$/, '').replace(/\/+$/, '');
function linkedSource(s) {
  if (!s.info.linked) return null;
  const ext = external.get(s.info.owner_id), ph = phoneNow.get(s.info.owner_id);
  if (ext && now() - ext.at < EXTERNAL_TTL) return 'pc';
  if (ph) return 'phone';
  return null;
}
function followOwner(userId, tr, source, newOnly) {
  for (const [roomId, s] of live) {
    if (!s.info.linked || String(s.info.owner_id) !== String(userId) || !inRoom(roomId).length) continue;
    if (source === 'phone' && linkedSource(s) === 'pc') continue;            // розширення на ПК точніше — воно головне
    if (!SC_URL.test(tr.url || '')) { pushState(roomId); continue; }         // без посилання на SoundCloud увімкнути не можемо
    const hasPos = tr.position !== null && tr.position !== undefined;
    if (!s.current || normUrl(s.current.url) !== normUrl(tr.url)) {
      s.current = { id: nextItem++, url: tr.url, title: tr.title, by: s.info.owner_name, fromOwner: source };
      s.playing = !!tr.playing; s.position = hasPos ? tr.position : 0; s.updatedAt = now(); s.votes.clear();
      pushState(roomId, { action: 'ownerTrack', byName: s.info.owner_name, title: tr.title });
      continue;
    }
    if (newOnly) continue;
    const expected = s.playing ? s.position + (now() - s.updatedAt) : s.position;
    const playChanged = !!tr.playing !== s.playing, jumped = hasPos && Math.abs(tr.position - expected) > 4000;
    if (!playChanged && !jumped) continue;
    s.playing = !!tr.playing; if (hasPos) s.position = tr.position; else s.position = expected; s.updatedAt = now();
    pushState(roomId, { action: playChanged ? (s.playing ? 'play' : 'pause') : 'seek', byName: s.info.owner_name });
  }
}

function advance(roomId, reason, byName) {
  const s = live.get(roomId);
  s.current = s.queue.shift() || null;
  s.playing = !!s.current; s.position = 0; s.updatedAt = now(); s.votes.clear();
  pushState(roomId, { action: reason, byName });
}
const checkVotes = (roomId) => { const s = live.get(roomId); if (s && s.current && s.votes.size >= needed(roomId)) advance(roomId, 'skipped'); };

function leaveRoom(ws, c) {
  const roomId = c.room; if (!roomId) return;
  c.room = null; c.track = null;
  const s = live.get(roomId);
  if (!s) return;
  if (!inRoom(roomId).some(([, x]) => x.user.id === c.user.id)) {
    s.votes.delete(c.user.id);
    for (const [w] of inRoom(roomId)) send(w, { type: 'chat', system: 'left', name: c.user.name });
  }
  if (!inRoom(roomId).length) live.delete(roomId);   // кімната спорожніла: музика зупиняється, сама кімната лишається
  else { pushState(roomId); checkVotes(roomId); }
}

wss.on('connection', (ws) => {
  ws.on('message', async (raw) => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    let c = conns.get(ws);

    if (m.type === 'hello') {
      const user = await db.userByToken(String(m.token || ''));
      if (!user) return send(ws, { type: 'authError' });
      conns.set(ws, { user, room: null, track: null, watch: new Set() });
      send(ws, { type: 'welcome', user });
      return announce(user.id);
    }
    if (!c) return;

    if (m.type === 'watch') {   // за чиїми статусами стежимо (друзі, переглянута людина)
      c.watch = new Set((m.ids || []).map(String).slice(0, 200));
      for (const id of c.watch) send(ws, { type: 'status', id, status: statusOf(id) });
      return;
    }
    if (m.type === 'join') {
      const roomId = String(m.room || '').replace(/\D/g, '');
      if (!ROOM_ID.test(roomId)) return send(ws, { type: 'joinError', error: 'noRoom' });
      if (!live.has(roomId)) {
        const info = await db.getRoom(roomId);
        if (!info) return send(ws, { type: 'joinError', error: 'noRoom' });
        info.linked = !!(info.settings && info.settings.linked);
        info.settings = { ...DEFAULT_SETTINGS, ...info.settings }; delete info.settings.linked;
        if (!live.has(roomId)) live.set(roomId, { info, current: null, queue: [], playing: false, position: 0, updatedAt: now(), votes: new Set() });
      }
      leaveRoom(ws, c);
      const already = inRoom(roomId).some(([, x]) => x.user.id === c.user.id);
      c.room = roomId;
      send(ws, { type: 'joined', isOwner: live.get(roomId).info.owner_id === c.user.id });
      if (!already) for (const [w, x] of inRoom(roomId)) if (w !== ws) send(w, { type: 'chat', system: 'joined', name: c.user.name });
      pushState(roomId);
      return announce(c.user.id);
    }
    if (m.type === 'leave') { leaveRoom(ws, c); return announce(c.user.id); }
    if (m.type === 'nowPlaying') {
      c.track = m.track ? { title: String(m.track.title || '').slice(0, 200), url: String(m.track.url || '').slice(0, 500),
        artwork: String(m.track.artwork || '').slice(0, 500), playing: !!m.track.playing } : null;
      announce(c.user.id);
      return c.room && pushState(c.room);
    }

    // Далі — дії всередині кімнати
    const s = c.room && live.get(c.room);
    if (!s) return;
    const isOwner = s.info.owner_id === c.user.id;
    if (m.type === 'settings' && isOwner) {
      for (const k of Object.keys(DEFAULT_SETTINGS)) if (k in (m.settings || {})) s.info.settings[k] = !!m.settings[k];
      if (!s.info.settings.vote) s.votes.clear();
      await db.saveRoomSettings(s.info.id, { ...s.info.settings, linked: !!s.info.linked });
      return pushState(c.room, { byName: c.user.name, action: 'settings' });
    }
    if (m.type === 'link' && isOwner) {
      s.info.linked = !!m.on; console.log(`кімната ${s.info.id}: привʼязка ${s.info.linked ? 'увімкнена' : 'вимкнена'}`);
      await db.saveRoomSettings(s.info.id, { ...s.info.settings, linked: s.info.linked });
      if (s.info.linked) {
        const ext = external.get(s.info.owner_id);
        if (ext && now() - ext.at < EXTERNAL_TTL) followOwner(s.info.owner_id, { ...ext, position: ext.position ?? null }, 'pc');
        else if (phoneNow.has(s.info.owner_id)) followOwner(s.info.owner_id, { ...phoneNow.get(s.info.owner_id), position: null, playing: true }, 'phone');
        else pollPhones(await db.listenbrainzOf([String(s.info.owner_id)]).catch(() => []));
      }
      return pushState(c.room, { byName: c.user.name, action: s.info.linked ? 'linked' : 'unlinked' });
    }
    if (s.info.linked && ['skip', 'control', 'voteSkip', 'ended'].includes(m.type)) return send(ws, { type: 'state', state: publicState(c.room), serverTime: now() });
    if (m.type === 'skip' && s.current && can(c, 'skip')) return advance(c.room, 'skippedBy', c.user.name);
    if (m.type === 'add' && can(c, 'add')) {
      const url = String(m.url || '').trim().slice(0, 500);
      if (!SC_URL.test(url)) return;
      const room = c.room, item = { id: nextItem++, url, title: await titleFor(url), by: c.user.name };
      const st = live.get(room); if (!st) return;
      if (!st.current) { st.current = item; st.playing = false; st.position = 0; st.updatedAt = now(); st.votes.clear(); }
      else st.queue.push(item);
      return pushState(room, { by: c.user.id, byName: c.user.name, action: 'added', title: item.title });
    }
    if (m.type === 'control' && s.current) {
      if (!can(c, 'control')) return send(ws, { type: 'state', state: publicState(c.room), serverTime: now() });
      const pos = Math.max(0, +m.position || 0);
      if (m.action === 'play') { s.playing = true; s.position = pos; }
      else if (m.action === 'pause') { s.playing = false; s.position = pos; }
      else if (m.action === 'seek') { s.position = pos; }
      else return;
      s.updatedAt = now();
      return pushState(c.room, { by: c.user.id, byName: c.user.name, action: m.action });
    }
    if (m.type === 'voteSkip' && s.current && can(c, 'vote')) {
      if (s.votes.has(c.user.id)) s.votes.delete(c.user.id); else s.votes.add(c.user.id);
      pushState(c.room, { by: c.user.id, byName: c.user.name, action: s.votes.has(c.user.id) ? 'voted' : 'unvoted' });
      return checkVotes(c.room);
    }
    if (m.type === 'ended' && s.current && s.current.id === m.id) return advance(c.room, 'ended');
    if (m.type === 'removeQueued' && isOwner) { s.queue = s.queue.filter(i => i.id !== m.id); return pushState(c.room); }
    if (m.type === 'chat') for (const [w] of inRoom(c.room)) send(w, { type: 'chat', name: c.user.name, text: String(m.text).slice(0, 500) });
  });

  ws.on('close', () => {
    const c = conns.get(ws); if (!c) return;
    leaveRoom(ws, c); conns.delete(ws); announce(c.user.id);
  });
});

db.init().then(() => server.listen(PORT, () => console.log(`Listen Together: http://localhost:${PORT}`)))
  .catch((e) => { console.error('База даних недоступна:', e.message); process.exit(1); });
