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
  // Перша версія зберігала логін як ID. Якщо база ще стара — створюємо таблиці заново (там були лише тестові акаунти).
  const old = await q(`SELECT 1 FROM information_schema.tables WHERE table_name = 'users'
    AND NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'users' AND column_name = 'login_key')`);
  if (old.rows.length) await q('DROP TABLE IF EXISTS friends, rooms, sessions, users CASCADE');
  await q(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, login_key TEXT NOT NULL UNIQUE, pass_hash TEXT NOT NULL, created_at TIMESTAMPTZ DEFAULT now());
    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, created_at TIMESTAMPTZ DEFAULT now());
    CREATE TABLE IF NOT EXISTS rooms (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      settings JSONB NOT NULL DEFAULT '{}', created_at TIMESTAMPTZ DEFAULT now());
    CREATE TABLE IF NOT EXISTS friends (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, friend_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      PRIMARY KEY (user_id, friend_id));
    ALTER TABLE users ADD COLUMN IF NOT EXISTS listenbrainz TEXT;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS email TEXT;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS verified BOOLEAN NOT NULL DEFAULT true;
    CREATE UNIQUE INDEX IF NOT EXISTS users_email_key ON users (email);
    CREATE TABLE IF NOT EXISTS email_codes (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, code_hash TEXT NOT NULL,
      expires_at TIMESTAMPTZ NOT NULL, attempts INT NOT NULL DEFAULT 0);`);
  await cleanupUnverified();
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

// Випадковий цифровий ID: для людей 8 цифр, для кімнат 6. Перша цифра не нуль.
const digits = (n) => String(crypto.randomInt(1, 10)) + Array.from({ length: n - 1 }, () => crypto.randomInt(0, 10)).join('');
const loginKey = (login) => login.normalize('NFC').toLowerCase();

// Реєстрація: пошта й ім'я мають бути унікальними, ID видаємо самі. Акаунт стає активним після коду з листа.
// Повертає { user } або { error: 'emailTaken' | 'loginTaken' }
async function createUser(email, login, password) {
  email = email.toLowerCase();
  // Якщо на цю пошту вже почали реєстрацію, але не підтвердили — даємо почати заново
  await q('DELETE FROM users WHERE email = $1 AND verified = false', [email]);
  for (let i = 0; i < 10; i++) {
    const id = digits(8);
    try {
      await q('INSERT INTO users (id, name, login_key, pass_hash, email, verified) VALUES ($1, $2, $3, $4, $5, false)',
        [id, login, loginKey(login), hashPassword(password), email]);
    } catch (e) {
      if (e.code !== '23505') throw e;
      const where = e.constraint || e.detail || '';
      if (/login_key/.test(where)) return { error: 'loginTaken' };
      if (/email/.test(where)) return { error: 'emailTaken' };
      continue;   // збігся ID — пробуємо інший
    }
    return { user: { id, name: login, email } };
  }
  throw new Error('Не вдалося створити ID');
}
// Незавершені реєстрації старші за добу видаляємо, щоб вони не займали імена
const cleanupUnverified = () => q("DELETE FROM users WHERE verified = false AND created_at < now() - interval '1 day'");

// Код підтвердження: 6 цифр, діє 15 хвилин, не більше 5 спроб
async function newEmailCode(userId) {
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  await q(`INSERT INTO email_codes (user_id, code_hash, expires_at) VALUES ($1, $2, now() + interval '15 minutes')
    ON CONFLICT (user_id) DO UPDATE SET code_hash = $2, expires_at = now() + interval '15 minutes', attempts = 0`, [userId, hashPassword(code)]);
  return code;
}
// Повертає { token, user } або { error: 'badCode' | 'codeExpired' }
async function verifyEmailCode(email, code) {
  const { rows } = await q(`SELECT u.id, u.name, c.code_hash, c.expires_at < now() AS expired, c.attempts
    FROM users u JOIN email_codes c ON c.user_id = u.id WHERE u.email = $1`, [String(email).toLowerCase()]);
  const r = rows[0];
  if (!r) return { error: 'badCode' };
  if (r.expired || r.attempts >= 5) return { error: 'codeExpired' };
  if (!/^\d{6}$/.test(code) || !checkPassword(code, r.code_hash)) {
    await q('UPDATE email_codes SET attempts = attempts + 1 WHERE user_id = $1', [r.id]);
    return { error: 'badCode' };
  }
  await q('DELETE FROM email_codes WHERE user_id = $1', [r.id]);
  await q('UPDATE users SET verified = true WHERE id = $1', [r.id]);
  return { token: await createSession(r.id), user: { id: r.id, name: r.name } };
}
async function verifyWithoutCode(userId) {
  const { rows } = await q('UPDATE users SET verified = true WHERE id = $1 RETURNING id, name', [userId]);
  return { token: await createSession(userId), user: rows[0] };
}
async function userByEmail(email) {
  const { rows } = await q('SELECT id, name, email, verified FROM users WHERE email = $1', [String(email).toLowerCase()]);
  return rows[0] || null;
}

// Вхід за іменем або поштою. Повертає { token, user }, { error: 'notVerified', userId, email } або null
async function login(loginOrEmail, password) {
  const v = loginOrEmail.trim();
  const { rows } = v.includes('@')
    ? await q('SELECT id, name, pass_hash, email, verified FROM users WHERE email = $1', [v.toLowerCase()])
    : await q('SELECT id, name, pass_hash, email, verified FROM users WHERE login_key = $1', [loginKey(v)]);
  const u = rows[0];
  if (!u || !checkPassword(password, u.pass_hash)) return null;
  if (!u.verified) return { error: 'notVerified', userId: u.id, email: u.email };
  return { token: await createSession(u.id), user: { id: u.id, name: u.name } };
}
async function createSession(userId) {
  const token = newToken();
  await q('INSERT INTO sessions (token, user_id) VALUES ($1, $2)', [token, userId]);
  return token;
}
const logout = (token) => q('DELETE FROM sessions WHERE token = $1', [token]);
async function userByToken(token) {
  if (!token) return null;
  const { rows } = await q('SELECT u.id, u.name FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = $1 AND u.verified', [token]);
  return rows[0] || null;
}
// Ім'я на ListenBrainz: звідти беремо, що людина слухає на телефоні
const setListenbrainz = (id, name) => q('UPDATE users SET listenbrainz = $2 WHERE id = $1', [id, name || null]);
async function getListenbrainz(id) { const { rows } = await q('SELECT listenbrainz FROM users WHERE id = $1', [id]); return rows[0] ? rows[0].listenbrainz : null; }
async function listenbrainzOf(ids) {   // для яких людей з цього списку вказано ім'я ListenBrainz
  if (!ids.length) return [];
  const { rows } = await q('SELECT id, listenbrainz FROM users WHERE id = ANY($1) AND listenbrainz IS NOT NULL', [ids]);
  return rows;
}
async function getUser(id) { const { rows } = await q('SELECT id, name FROM users WHERE id = $1', [id]); return rows[0] || null; }

async function createRoom(name, ownerId, settings) {
  for (let i = 0; i < 10; i++) {
    const id = digits(6);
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

module.exports = { verifyWithoutCode, newEmailCode, verifyEmailCode, userByEmail, cleanupUnverified, setListenbrainz, getListenbrainz, listenbrainzOf, init, createUser, login, logout, userByToken, getUser, createRoom, getRoom, myRooms, saveRoomSettings, friendsOf, addFriend, removeFriend };
