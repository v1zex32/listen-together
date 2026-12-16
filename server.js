// Сервер: роздає сайт, API для акаунтів/кімнат/друзів і синхронізує кімнати через WebSocket.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');
const db = require('./db');

const PORT = process.env.PORT || 3000;
const PUBLIC = path.join(__dirname, 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.png': 'image/png' };
const DEFAULT_SETTINGS = { control: false, add: true, vote: true, skip: false };   // що можуть звичайні слухачі
const USER_ID = /^[a-z0-9_]{3,20}$/;
const ROOM_ID = /^[A-Z0-9]{6}$/;
const SC_URL = /^https:\/\/(www\.|m\.|on\.)?soundcloud\.com\/\S+$/;
const now = () => Date.now();

// ---------- HTTP: сторінки й API ----------
// Захист від підбору пароля і масових реєстрацій: рахуємо спроби з однієї адреси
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
  if (req.method === 'POST' && p === '/api/register') {
    if (tooMany('reg', ip)) return json(res, 429, { error: 'tooMany' });
    const b = await readBody(req);
    const id = String(b.id || '').trim().toLowerCase(), name = String(b.name || '').trim().slice(0, 30), pw = String(b.password || '');
    if (!USER_ID.test(id)) return json(res, 400, { error: 'badId' });
    if (!name) return json(res, 400, { error: 'badName' });
    if (pw.length < 6) return json(res, 400, { error: 'badPassword' });
    const token = await db.createUser(id, name, pw);
    if (!token) return json(res, 409, { error: 'idTaken' });
    count('reg', ip);
    return json(res, 200, { token, user: { id, name } });
  }
  if (req.method === 'POST' && p === '/api/login') {
    if (tooMany('fail', ip)) return json(res, 429, { error: 'tooMany' });
    const b = await readBody(req);
    const id = String(b.id || '').trim().toLowerCase();
    const token = await db.login(id, String(b.password || ''));
    if (!token) { count('fail', ip); return json(res, 401, { error: 'wrongLogin' }); }
    return json(res, 200, { token, user: await db.getUser(id) });
  }
  const me = await db.userByToken(tokenOf(req));
  if (!me) return json(res, 401, { error: 'notLoggedIn' });

  if (req.method === 'POST' && p === '/api/logout') { await db.logout(tokenOf(req)); return json(res, 200, {}); }
  if (req.method === 'GET' && p === '/api/me') return json(res, 200, { user: me, friends: await db.friendsOf(me.id), rooms: await db.myRooms(me.id) });
  let m;
  if (req.method === 'GET' && (m = p.match(/^\/api\/users\/([a-z0-9_]+)$/))) {
    const u = await db.getUser(m[1]); return u ? json(res, 200, { user: u }) : json(res, 404, { error: 'noUser' });
  }
  if (req.method === 'POST' && p === '/api/friends') {
    const b = await readBody(req); const id = String(b.id || '').toLowerCase();
    if (id === me.id) return json(res, 400, { error: 'self' });
    if (!(await db.getUser(id))) return json(res, 404, { error: 'noUser' });
    await db.addFriend(me.id, id); return json(res, 200, { friends: await db.friendsOf(me.id) });
  }
  if (req.method === 'DELETE' && (m = p.match(/^\/api\/friends\/([a-z0-9_]+)$/))) {
    await db.removeFriend(me.id, m[1]); return json(res, 200, { friends: await db.friendsOf(me.id) });
  }
  if (req.method === 'POST' && p === '/api/rooms') {
    const b = await readBody(req);
    const name = String(b.name || '').trim().slice(0, 40) || `${me.name}`;
    return json(res, 200, { room: await db.createRoom(name, me.id, DEFAULT_SETTINGS) });
  }
  if (req.method === 'GET' && (m = p.match(/^\/api\/rooms\/([A-Za-z0-9]+)$/))) {
    const r = await db.getRoom(m[1].toUpperCase()); return r ? json(res, 200, { room: { id: r.id, name: r.name, ownerName: r.owner_name } }) : json(res, 404, { error: 'noRoom' });
  }
  return json(res, 404, { error: 'notFound' });
}

const server = http.createServer(async (req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p.startsWith('/api/')) {
    try { return await api(req, res, p); } catch (e) { console.error(e); return json(res, 500, { error: 'server' }); }
  }
  if (p === '/' || p.startsWith('/room/') || p.startsWith('/u/')) p = '/index.html';
  const file = path.normalize(path.join(PUBLIC, p));
  if (!file.startsWith(PUBLIC)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  });
});

// ---------- WebSocket: кімнати, статуси ----------
const wss = new WebSocketServer({ server });
const conns = new Map();   // ws -> { user:{id,name}, room:id|null, track, watch:Set }
const live = new Map();    // roomId -> { info, current, queue, playing, position, updatedAt, votes }
let nextItem = 1;

const send = (ws, msg) => ws.readyState === 1 && ws.send(JSON.stringify(msg));
const inRoom = (roomId) => [...conns.entries()].filter(([, c]) => c.room === roomId);
const uniqueMembers = (roomId) => [...new Map(inRoom(roomId).map(([, c]) => [c.user.id, c.user])).values()];
const needed = (roomId) => Math.floor(uniqueMembers(roomId).length / 2) + 1;   // більшість людей
const can = (c, perm) => { const r = live.get(c.room); return !!r && (r.info.owner_id === c.user.id || !!r.info.settings[perm]); };

function publicState(roomId) {
  const s = live.get(roomId);
  return { room: { id: s.info.id, name: s.info.name, ownerId: s.info.owner_id, ownerName: s.info.owner_name },
    current: s.current, queue: s.queue, playing: s.playing, position: s.position, updatedAt: s.updatedAt,
    votes: [...s.votes], needed: needed(roomId), settings: s.info.settings,
    members: uniqueMembers(roomId).map(u => ({ ...u, track: statusOf(u.id).track })) };
}
const pushState = (roomId, extra = {}) => { if (!live.has(roomId)) return; const st = publicState(roomId); for (const [ws] of inRoom(roomId)) send(ws, { type: 'state', state: st, serverTime: now(), ...extra }); };

// Статус людини: онлайн чи ні, в якій кімнаті і що грає (з усіх її вкладок беремо «найцікавішу»)
function statusOf(userId) {
  const mine = [...conns.values()].filter(c => c.user.id === userId);
  if (!mine.length) return { online: false };
  const best = mine.find(c => c.track && c.track.playing) || mine.find(c => c.room) || mine[0];
  const r = best.room && live.get(best.room);
  return { online: true, room: r ? { id: r.info.id, name: r.info.name } : null, track: best.track || null };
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
      const roomId = String(m.room || '').toUpperCase();
      if (!ROOM_ID.test(roomId)) return send(ws, { type: 'joinError', error: 'noRoom' });
      if (!live.has(roomId)) {
        const info = await db.getRoom(roomId);
        if (!info) return send(ws, { type: 'joinError', error: 'noRoom' });
        info.settings = { ...DEFAULT_SETTINGS, ...info.settings };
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
      await db.saveRoomSettings(s.info.id, s.info.settings);
      return pushState(c.room, { byName: c.user.name, action: 'settings' });
    }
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
