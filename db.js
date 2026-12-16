// Робота з базою даних PostgreSQL: акаунти, сесії, кімнати, друзі.
const { Pool } = require('pg');
const crypto = require('crypto');

const url = process.env.DATABASE_URL;
if (!url) { console.error('Потрібна змінна DATABASE_URL (адреса бази PostgreSQL)'); process.exit(1); }
// Спершу пробуємо захищене з'єднання (SSL); якщо база його не підтримує — звичайне.
let pool = new Pool({ connectionString: url, ssl: process.env.PGSSL === 'off' ? false : { rejectUnauthorized: false } });
const q = (text, params) => pool.query(text, params);
async function connectPool() {
  try { await pool.query('SELECT 1'); }
  catch (e) {
    if (!/SSL|ssl/.test(e.message)) throw e;
    await pool.end().catch(() => {});
    pool = new Pool({ connectionString: url, ssl: false });
    await pool.query('SELECT 1');
  }
}

async function init() {
  await connectPool();
  await q(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, pass_hash TEXT NOT NULL, created_at TIMESTAMPTZ DEFAULT now());
    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, created_at TIMESTAMPTZ DEFAULT now());
    CREATE TABLE IF NOT EXISTS rooms (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      settings JSONB NOT NULL DEFAULT '{}', created_at TIMESTAMPTZ DEFAULT now());
    CREATE TABLE IF NOT EXISTS friends (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, friend_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      PRIMARY KEY (user_id, friend_id));`);
}

// Паролі зберігаємо лише як «відбиток» (scrypt), сам пароль ніде не лежить.
function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  return salt + ':' + crypto.scryptSync(pw, salt, 64).toString('hex');
}
function checkPassword(pw, stored) {
  const [salt, hash] = stored.split(':');
  const test = crypto.scryptSync(pw, salt, 64);
  return crypto.timingSafeEqual(test, Buffer.from(hash, 'hex'));
}
const newToken = () => crypto.randomBytes(32).toString('hex');

async function createUser(id, name, password) {
  try { await q('INSERT INTO users (id, name, pass_hash) VALUES ($1, $2, $3)', [id, name, hashPassword(password)]); }
  catch (e) { if (e.code === '23505') return null; throw e; }   // такий ID вже зайнятий
  return createSession(id);
}
async function login(id, password) {
  const { rows } = await q('SELECT pass_hash FROM users WHERE id = $1', [id]);
  if (!rows[0] || !checkPassword(password, rows[0].pass_hash)) return null;
  return createSession(id);
}
async function createSession(userId) {
  const token = newToken();
  await q('INSERT INTO sessions (token, user_id) VALUES ($1, $2)', [token, userId]);
  return token;
}
const logout = (token) => q('DELETE FROM sessions WHERE token = $1', [token]);
async function userByToken(token) {
  if (!token) return null;
  const { rows } = await q('SELECT u.id, u.name FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = $1', [token]);
  return rows[0] || null;
}
async function getUser(id) { const { rows } = await q('SELECT id, name FROM users WHERE id = $1', [id]); return rows[0] || null; }

const ROOM_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';   // без 0/O та 1/I, щоб не плутати
async function createRoom(name, ownerId, settings) {
  for (let i = 0; i < 10; i++) {
    const id = Array.from(crypto.randomBytes(6), b => ROOM_CHARS[b % ROOM_CHARS.length]).join('');
    try { await q('INSERT INTO rooms (id, name, owner_id, settings) VALUES ($1, $2, $3, $4)', [id, name, ownerId, settings]); return { id, name, owner_id: ownerId, settings }; }
    catch (e) { if (e.code !== '23505') throw e; }
  }
  throw new Error('Не вдалося створити ID кімнати');
}
async function getRoom(id) {
  const { rows } = await q('SELECT r.id, r.name, r.owner_id, r.settings, u.name AS owner_name FROM rooms r JOIN users u ON u.id = r.owner_id WHERE r.id = $1', [id]);
  return rows[0] || null;
}
async function myRooms(userId) {
  const { rows } = await q('SELECT id, name FROM rooms WHERE owner_id = $1 ORDER BY created_at DESC LIMIT 20', [userId]);
  return rows;
}
const saveRoomSettings = (id, settings) => q('UPDATE rooms SET settings = $2 WHERE id = $1', [id, settings]);

async function friendsOf(userId) {
  const { rows } = await q('SELECT u.id, u.name FROM friends f JOIN users u ON u.id = f.friend_id WHERE f.user_id = $1 ORDER BY u.name', [userId]);
  return rows;
}
const addFriend = (userId, friendId) => q('INSERT INTO friends VALUES ($1, $2) ON CONFLICT DO NOTHING', [userId, friendId]);
const removeFriend = (userId, friendId) => q('DELETE FROM friends WHERE user_id = $1 AND friend_id = $2', [userId, friendId]);

module.exports = { init, createUser, login, logout, userByToken, getUser, createRoom, getRoom, myRooms, saveRoomSettings, friendsOf, addFriend, removeFriend };
