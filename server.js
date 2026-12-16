// Сервер: роздає сайт і синхронізує кімнати через WebSocket.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 3000;
const PUBLIC = path.join(__dirname, 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };

const server = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p === '/' || p.startsWith('/room/')) p = '/index.html';
  const file = path.normalize(path.join(PUBLIC, p));
  if (!file.startsWith(PUBLIC)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  });
});

const wss = new WebSocketServer({ server });
const rooms = new Map();   // roomId -> стан кімнати
const users = new Map();   // ws -> { id, name, room, track }
let nextId = 1, nextItem = 1;

const now = () => Date.now();
const SC_URL = /^https:\/\/(www\.|m\.|on\.)?soundcloud\.com\/\S+$/;

// Що можуть звичайні слухачі. Творець кімнати може все й сам змінює ці налаштування.
const DEFAULT_SETTINGS = { control: false, add: true, vote: true, skip: false };
function getRoom(id) {
  if (!rooms.has(id)) rooms.set(id, { current: null, queue: [], playing: false, position: 0, updatedAt: now(), votes: new Set(),
    ownerKey: null, ownerName: null, settings: { ...DEFAULT_SETTINGS } });
  return rooms.get(id);
}
const can = (u, perm) => u.isOwner || !!getRoom(u.room).settings[perm];
const members = (room) => [...users.values()].filter(u => u.room === room);
const needed = (room) => Math.floor(members(room).length / 2) + 1;   // більшість
const publicState = (id) => {
  const s = getRoom(id);
  return { current: s.current, queue: s.queue, playing: s.playing, position: s.position, updatedAt: s.updatedAt,
    votes: [...s.votes], needed: needed(id), ownerName: s.ownerName, settings: s.settings };
};
const send = (ws, msg) => ws.readyState === 1 && ws.send(JSON.stringify(msg));
const toRoom = (room, msg) => { for (const [ws, u] of users) if (u.room === room) send(ws, msg); };
const pushState = (room, extra = {}) => toRoom(room, { type: 'state', state: publicState(room), serverTime: now(), ...extra });
const broadcastPresence = () => {
  const list = [...users.values()].map(u => ({ id: u.id, name: u.name, room: u.room, track: u.track }));
  for (const ws of users.keys()) send(ws, { type: 'presence', users: list });
};

// Назва треку через відкритий oEmbed SoundCloud (ключ не потрібен)
async function titleFor(url) {
  try {
    const r = await fetch('https://soundcloud.com/oembed?format=json&url=' + encodeURIComponent(url), { signal: AbortSignal.timeout(4000) });
    if (r.ok) { const j = await r.json(); return j.title; }
  } catch {}
  return decodeURIComponent(new URL(url).pathname.split('/').filter(Boolean).join(' / '));
}

function advance(room, reason, byName) {
  const s = getRoom(room);
  s.current = s.queue.shift() || null;
  s.playing = !!s.current; s.position = 0; s.updatedAt = now(); s.votes.clear();
  pushState(room, { action: reason, byName });
}
function checkVotes(room) {
  const s = getRoom(room);
  if (s.current && s.votes.size >= needed(room)) advance(room, 'skipped');
}

wss.on('connection', (ws) => {
  ws.on('message', async (raw) => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    const u = users.get(ws);

    if (m.type === 'hello') {
      const name = String(m.name || 'Guest').slice(0, 30);
      const room = String(m.room || 'lobby').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 30) || 'lobby';
      const key = String(m.clientId || '').slice(0, 64);
      const r = getRoom(room);
      if (!r.ownerKey && key) { r.ownerKey = key; r.ownerName = name; }   // хто перший зайшов у нову кімнату — її творець
      const isOwner = !!key && key === r.ownerKey;
      if (isOwner) r.ownerName = name;
      users.set(ws, { id: nextId++, name, room, track: null, isOwner });
      send(ws, { type: 'welcome', you: users.get(ws).id, isOwner });
      pushState(room);                                   // оновлюємо «скільки голосів треба» для всіх
      toRoom(room, { type: 'chat', system: 'joined', name });
      return broadcastPresence();
    }
    if (!u) return;
    const s = getRoom(u.room);

    if (m.type === 'settings' && u.isOwner) {
      for (const k of Object.keys(DEFAULT_SETTINGS)) if (k in (m.settings || {})) s.settings[k] = !!m.settings[k];
      if (!s.settings.vote) s.votes.clear();
      return pushState(u.room, { by: u.id, byName: u.name, action: 'settings' });
    }
    if (m.type === 'skip' && s.current && can(u, 'skip')) return advance(u.room, 'skippedBy', u.name);
    if (m.type === 'add') {
      if (!can(u, 'add')) return;                              // додати трек: грає одразу або стає в чергу
      const url = String(m.url || '').trim().slice(0, 500);
      if (!SC_URL.test(url)) return;
      const item = { id: nextItem++, url, title: await titleFor(url), by: u.name };
      if (!s.current) { s.current = item; s.playing = false; s.position = 0; s.updatedAt = now(); s.votes.clear(); }
      else s.queue.push(item);
      return pushState(u.room, { by: u.id, byName: u.name, action: 'added', title: item.title });
    }
    if (m.type === 'control' && s.current) {
      if (!can(u, 'control')) return send(ws, { type: 'state', state: publicState(u.room), serverTime: now() });   // не можна — повертаємо людину до стану кімнати             // play / pause / seek
      const pos = Math.max(0, +m.position || 0);
      if (m.action === 'play') { s.playing = true; s.position = pos; }
      else if (m.action === 'pause') { s.playing = false; s.position = pos; }
      else if (m.action === 'seek') { s.position = pos; }
      else return;
      s.updatedAt = now();
      return pushState(u.room, { by: u.id, byName: u.name, action: m.action });
    }
    if (m.type === 'voteSkip' && s.current && can(u, 'vote')) {
      if (s.votes.has(u.id)) s.votes.delete(u.id); else s.votes.add(u.id);
      pushState(u.room, { by: u.id, byName: u.name, action: s.votes.has(u.id) ? 'voted' : 'unvoted' });
      return checkVotes(u.room);
    }
    if (m.type === 'ended' && s.current && s.current.id === m.id) return advance(u.room, 'ended');
    if (m.type === 'removeQueued' && u.isOwner) { s.queue = s.queue.filter(i => i.id !== m.id); return pushState(u.room); }
    if (m.type === 'nowPlaying') {
      u.track = m.track ? { title: String(m.track.title || '').slice(0, 200), url: String(m.track.url || '').slice(0, 500),
        artwork: String(m.track.artwork || '').slice(0, 500), playing: !!m.track.playing } : null;
      return broadcastPresence();
    }
    if (m.type === 'chat') toRoom(u.room, { type: 'chat', name: u.name, text: String(m.text).slice(0, 500) });
  });

  ws.on('close', () => {
    const u = users.get(ws); users.delete(ws);
    if (u) {
      toRoom(u.room, { type: 'chat', system: 'left', name: u.name });
      const s = getRoom(u.room); s.votes.delete(u.id);
      if (!members(u.room).length) rooms.delete(u.room);   // кімната спорожніла — забуваємо її
      else { pushState(u.room); checkVotes(u.room); }
    }
    broadcastPresence();
  });
});

server.listen(PORT, () => console.log(`Listen Together: http://localhost:${PORT}`));
