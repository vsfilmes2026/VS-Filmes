\
require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const Database = require('better-sqlite3');
const fs = require('fs');
const path = require('path');

const required = ['JWT_SECRET', 'ADMIN_EMAIL', 'ADMIN_PASSWORD'];
for (const key of required) {
  if (!process.env[key]) {
    console.error(`Configuração obrigatória ausente: ${key}`);
    process.exit(1);
  }
}
if (process.env.JWT_SECRET.length < 32) {
  console.error('JWT_SECRET precisa ter pelo menos 32 caracteres.');
  process.exit(1);
}

const dbFile = process.env.DATABASE_FILE || './data/vs-filmes.sqlite';
fs.mkdirSync(path.dirname(path.resolve(dbFile)), { recursive: true });
const db = new Database(dbFile);
db.pragma('journal_mode = WAL');
db.exec(`
CREATE TABLE IF NOT EXISTS admins (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS titles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  type TEXT NOT NULL CHECK(type IN ('Filmes','Séries','Animes')),
  year INTEGER NOT NULL,
  genre TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  poster_url TEXT NOT NULL DEFAULT '',
  playback_url TEXT NOT NULL DEFAULT '',
  published INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
`);
const count = db.prepare('SELECT COUNT(*) AS n FROM admins').get().n;
if (count === 0) {
  const hash = bcrypt.hashSync(process.env.ADMIN_PASSWORD, 12);
  db.prepare('INSERT INTO admins(email,password_hash) VALUES(?,?)')
    .run(process.env.ADMIN_EMAIL.toLowerCase(), hash);
  console.log('Administrador inicial criado. Altere a senha após o primeiro acesso.');
}

const app = express();
app.disable('x-powered-by');
app.use(helmet());
const allowed = (process.env.CORS_ORIGIN || '').split(',').map(x => x.trim()).filter(Boolean);
app.use(cors({
  origin(origin, cb) {
    if (!origin || allowed.length === 0 || allowed.includes(origin)) return cb(null, true);
    return cb(new Error('Origem não permitida pelo CORS'));
  }
}));
app.use(express.json({ limit: '200kb' }));
app.use('/api/auth', rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: true, legacyHeaders: false }));
app.use('/api/admin', rateLimit({ windowMs: 15 * 60 * 1000, limit: 120, standardHeaders: true, legacyHeaders: false }));

function tokenFor(admin) {
  return jwt.sign({ sub: String(admin.id), role: 'admin', email: admin.email },
    process.env.JWT_SECRET, { expiresIn: '8h', issuer: 'vs-filmes-api' });
}
function auth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET, { issuer: 'vs-filmes-api' });
    if (payload.role !== 'admin') throw new Error('role');
    req.admin = payload;
    next();
  } catch {
    res.status(401).json({ error: 'Sessão inválida ou expirada. Entre novamente.' });
  }
}
function validTitle(body) {
  const title = String(body.title || '').trim();
  const type = String(body.type || '');
  const year = Number(body.year);
  const genre = String(body.genre || '').trim();
  const description = String(body.description || '').trim();
  const poster_url = String(body.poster_url || '').trim();
  const playback_url = String(body.playback_url || '').trim();
  if (!title || title.length > 120) return 'Título obrigatório (até 120 caracteres).';
  if (!['Filmes','Séries','Animes'].includes(type)) return 'Categoria inválida.';
  if (!Number.isInteger(year) || year < 1900 || year > 2100) return 'Ano inválido.';
  if (!genre || genre.length > 80) return 'Gênero obrigatório (até 80 caracteres).';
  for (const u of [poster_url, playback_url]) {
    if (u && (!/^https:\/\//i.test(u) || u.length > 2048)) return 'Links precisam ser HTTPS e ter até 2048 caracteres.';
  }
  if (description.length > 2000) return 'Sinopse muito longa.';
  return { title, type, year, genre, description, poster_url, playback_url };
}

app.get('/api/health', (_req, res) => res.json({ status: 'ok', service: 'VS Filmes API', version: 1 }));
app.post('/api/auth/login', (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  const admin = db.prepare('SELECT * FROM admins WHERE email=?').get(email);
  if (!admin || !bcrypt.compareSync(password, admin.password_hash)) {
    return res.status(401).json({ error: 'E-mail ou senha incorretos.' });
  }
  res.json({ token: tokenFor(admin), expiresIn: 28800, admin: { email: admin.email } });
});
app.get('/api/titles', (_req, res) => {
  const rows = db.prepare(`SELECT id,title,type,year,genre,description,poster_url,playback_url
    FROM titles WHERE published=1 ORDER BY created_at DESC, id DESC`).all();
  res.json({ items: rows });
});
app.get('/api/admin/titles', auth, (_req, res) => {
  const rows = db.prepare('SELECT * FROM titles ORDER BY created_at DESC,id DESC').all();
  res.json({ items: rows });
});
app.post('/api/admin/titles', auth, (req, res) => {
  const data = validTitle(req.body);
  if (typeof data === 'string') return res.status(400).json({ error: data });
  const result = db.prepare(`INSERT INTO titles(title,type,year,genre,description,poster_url,playback_url,published)
    VALUES(@title,@type,@year,@genre,@description,@poster_url,@playback_url,1)`).run(data);
  res.status(201).json({ item: db.prepare('SELECT * FROM titles WHERE id=?').get(result.lastInsertRowid) });
});
app.put('/api/admin/titles/:id', auth, (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) return res.status(400).json({ error: 'ID inválido.' });
  const data = validTitle(req.body);
  if (typeof data === 'string') return res.status(400).json({ error: data });
  const result = db.prepare(`UPDATE titles SET title=@title,type=@type,year=@year,genre=@genre,
    description=@description,poster_url=@poster_url,playback_url=@playback_url,updated_at=CURRENT_TIMESTAMP
    WHERE id=@id`).run({ ...data, id });
  if (!result.changes) return res.status(404).json({ error: 'Título não encontrado.' });
  res.json({ item: db.prepare('SELECT * FROM titles WHERE id=?').get(id) });
});
app.patch('/api/admin/titles/:id/publish', auth, (req, res) => {
  const id = Number(req.params.id), published = req.body.published ? 1 : 0;
  const result = db.prepare('UPDATE titles SET published=?,updated_at=CURRENT_TIMESTAMP WHERE id=?').run(published,id);
  if (!result.changes) return res.status(404).json({ error: 'Título não encontrado.' });
  res.json({ ok: true });
});
app.delete('/api/admin/titles/:id', auth, (req, res) => {
  const result = db.prepare('DELETE FROM titles WHERE id=?').run(Number(req.params.id));
  if (!result.changes) return res.status(404).json({ error: 'Título não encontrado.' });
  res.json({ ok: true });
});

const port = Number(process.env.PORT || 3000);
app.listen(port, '0.0.0.0', () => console.log(`VS Filmes API ouvindo na porta ${port}`));
