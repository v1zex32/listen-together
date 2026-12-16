// Простий сервер: роздає сайт і синхронізує кімнати через WebSocket.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 3000;
const PUBLIC = path.join(__dirname, 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css',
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
const rooms = new Map();   // roomId -> { url, playing, position, updatedAt }
const users = new Map();   // ws -> { id, name, room, track }
let nextId = 1;

const now = () => Date.now();
const roomState = (id) => {
  if (!rooms.has(id)) rooms.set(id, { url: null, playing: false, position: 0, updatedAt: now() });
  return rooms.get(id);
};
const send = (ws, msg) => ws.readyState === 1 && ws.send(JSON.stringify(msg));
const toRoom = (room, msg, except) => {
  for (const [ws, u] of users) if (u.room === room && ws !== except) send(ws, msg);
};
const broadcastPresence = () => {
  const list = [...users.values()].map(u => ({ id: u.id, name: u.name, room: u.room, track: u.track }));
  for (const ws of users.keys()) send(ws, { type: 'presence', users: list });
};

wss.on('connection', (ws) => {
  ws.on('message', (raw) => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    const u = users.get(ws);

    if (m.type === 'hello') {
      const name = String(m.name || 'Гість').slice(0, 30);
      const room = String(m.room || 'lobby').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 30) || 'lobby';
      users.set(ws, { id: nextId++, name, room, track: null });
      send(ws, { type: 'state', state: roomState(room), serverTime: now(), you: users.get(ws).id });
      toRoom(room, { type: 'chat', system: true, text: `${name} приєднується` }, ws);
      return broadcastPresence();
    }
    if (!u) return;

    if (m.type === 'control') {           // load / play / pause / seek
      const s = roomState(u.room);
      if (m.action === 'load') { s.url = String(m.url).slice(0, 500); s.playing = false; s.position = 0; }
      if (m.action === 'play') { s.playing = true; s.position = +m.position || 0; }
      if (m.action === 'pause') { s.playing = false; s.position = +m.position || 0; }
      if (m.action === 'seek') { s.position = +m.position || 0; }
      s.updatedAt = now();
      toRoom(u.room, { type: 'state', state: s, serverTime: now(), by: u.name, action: m.action }, ws);
    }
    if (m.type === 'nowPlaying') {
      u.track = m.track ? { title: String(m.track.title || '').slice(0, 200), url: String(m.track.url || '').slice(0, 500),
        artwork: String(m.track.artwork || '').slice(0, 500), playing: !!m.track.playing } : null;
      broadcastPresence();
    }
    if (m.type === 'chat') {
      toRoom(u.room, { type: 'chat', name: u.name, text: String(m.text).slice(0, 500) });
    }
  });
  ws.on('close', () => {
    const u = users.get(ws); users.delete(ws);
    if (u) toRoom(u.room, { type: 'chat', system: true, text: `${u.name} виходить` });
    // Кімната спорожніла — забуваємо її стан, щоб наступного разу почати з тиші
    if (u && ![...users.values()].some(x => x.room === u.room)) rooms.delete(u.room);
    broadcastPresence();
  });
});

server.listen(PORT, () => console.log(`Listen Together: http://localhost:${PORT}`));
