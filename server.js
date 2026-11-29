const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const session = require('express-session');
const { DatabaseSync } = require('node:sqlite');

const app = express();
const PORT = process.env.PORT || 3000;
const DB_PATH = path.join(__dirname, 'db', 'qa.sqlite');

// In production, set SESSION_SECRET via environment variable.
// Never commit real secrets to source control.
const SESSION_SECRET = process.env.SESSION_SECRET || 'dev-secret-change-me';

let db;

/* --------------------------------------------------------------
   Database initialization (node:sqlite = built-in SQLite)
   -------------------------------------------------------------- */
function initDb() {
  // Open (or create) the SQLite file directly. node:sqlite persists
  // automatically — no import/export dance needed.
  db = new DatabaseSync(DB_PATH);

  // Create tables from schema.sql
  const schema = fs.readFileSync(path.join(__dirname, 'db', 'schema.sql'), 'utf8');
  db.exec(schema);

  // Migration: add asker_id column to existing askers_questions table
  try {
    db.exec('ALTER TABLE askers_questions ADD COLUMN asker_id INTEGER');
  } catch (e) {
    // Column already exists — safe to ignore
  }

  console.log('Database initialized at', DB_PATH);
}

/* --------------------------------------------------------------
   Express middleware
   -------------------------------------------------------------- */
app.use(express.json());
app.use(session({
  secret: SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: 'lax',
    secure: false,
    maxAge: 1000 * 60 * 60 * 24
  }
}));
app.use(express.static(path.join(__dirname, 'public')));

/* --------------------------------------------------------------
   Helper: convert ? positional params to :p0, :p1 named params
   node:sqlite requires named parameters with object arguments
   -------------------------------------------------------------- */
function prepare(sql, paramsArray) {
  let i = 0;
  const namedSql = sql.replace(/\?/g, () => `:p${i++}`);
  const namedParams = {};
  if (paramsArray) {
    paramsArray.forEach((v, idx) => { namedParams[`p${idx}`] = v; });
  }
  const stmt = db.prepare(namedSql);
  // Auto-bind named params to run/get/all so callers don't need to pass them
  const origRun = stmt.run.bind(stmt);
  const origGet = stmt.get.bind(stmt);
  const origAll = stmt.all.bind(stmt);
  stmt.run = () => origRun(namedParams);
  stmt.get = () => origGet(namedParams);
  stmt.all = () => origAll(namedParams);
  return stmt;
}

/* --------------------------------------------------------------
   Helper: generate a unique random responder nickname
   -------------------------------------------------------------- */
async function generateUniqueNickname() {
  for (let attempt = 0; attempt < 10; attempt++) {
    const nickname = 'Responder_' + Math.floor(1000 + Math.random() * 9000);
    const existing = prepare('SELECT id FROM responders WHERE nickname = ?', [nickname]).get();
    if (!existing) return nickname;
  }
  return 'Responder_' + Date.now().toString().slice(-4);
}

/* --------------------------------------------------------------
   Helper: hash email + phone into a private identity hash
   -------------------------------------------------------------- */
function makeIdentityHash(email, phone) {
  return crypto.createHash('sha256').update(email + '|' + (phone || '')).digest('hex');
}

/* --------------------------------------------------------------
   Middleware: require logged-in responder
   -------------------------------------------------------------- */
function requireResponder(req, res, next) {
  if (!req.session.responderId) {
    return res.status(401).json({ error: 'Not logged in' });
  }
  next();
}

/* --------------------------------------------------------------
   Middleware: require logged-in asker
   -------------------------------------------------------------- */
function requireAsker(req, res, next) {
  if (!req.session.askerId) {
    return res.status(401).json({ error: 'Not logged in as asker' });
  }
  next();
}

/* --------------------------------------------------------------
   Routes
   -------------------------------------------------------------- */

// Home page: the anonymous ask form
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Private question page: askers visit /q/<token> to see their question
app.get('/q/:token', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'question.html'));
});

// Responder sign-up page
app.get('/responder/signup', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'signup.html'));
});

// Responder login page
app.get('/responder/login', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'login.html'));
});

// Responder dashboard (placeholder for Stage 4)
app.get('/responder/dashboard', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'dashboard.html'));
});

// API: submit a new question
app.post('/api/ask', (req, res) => {
  const { category, age_group, question } = req.body;

  if (!category || !age_group || !question) {
    return res.status(400).json({ error: 'Missing required fields' });
  }

  // Long random token = private link for the asker
  const token = crypto.randomBytes(32).toString('hex');
  const now = new Date().toISOString();

  // Link to logged-in asker if available, otherwise anonymous
  const askerId = req.session.askerId || null;

  const stmt = prepare(
    'INSERT INTO askers_questions (token, category, age_group, question_text, created_at, asker_id) VALUES (?, ?, ?, ?, ?, ?)',
    [token, category, age_group, question, now, askerId]
  );
  stmt.run();

  const link = `${req.protocol}://${req.get('host')}/q/${token}`;
  res.json({ token, link });
});

// API: fetch a question by its private token
app.get('/api/question/:token', (req, res) => {
  const { token } = req.params;
  const row = prepare('SELECT token, category, age_group, question_text, status, answer_text, created_at, answered_at, asker_id FROM askers_questions WHERE token = ?', [token]).get();

  if (!row) {
    return res.status(404).json({ error: 'Question not found' });
  }

  res.json(row);
});

// ------------------------------------------------------------
// Responder authentication API
// ------------------------------------------------------------

// API: responder sign-up
app.post('/api/responder/signup', async (req, res) => {
  const { email, password, phone } = req.body;

  if (!email || !password) {
    return res.status(400).json({ error: 'Email and password are required' });
  }

  if (!email.includes('@')) {
    return res.status(400).json({ error: 'Invalid email address' });
  }

  if (password.length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters' });
  }

  // Check if email already exists
  const existingEmail = prepare('SELECT id FROM responders WHERE email = ?', [email]).get();
  if (existingEmail) {
    return res.status(409).json({ error: 'Email already registered' });
  }

  // Compute private identity hash (email + phone, never stored in plain text)
  const identityHash = makeIdentityHash(email, phone || null);

  // Check if this identity is banned
  const ban = prepare('SELECT id FROM bans WHERE identity_hash = ? AND permanent = 1', [identityHash]).get();
  if (ban) {
    return res.status(403).json({ error: 'This identity is banned from registering' });
  }

  // Hash password with bcrypt
  const passwordHash = bcrypt.hashSync(password, 10);

  // Generate random nickname (responder cannot choose it)
  const nickname = await generateUniqueNickname();
  const now = new Date().toISOString();

  const stmt = prepare(
    'INSERT INTO responders (email, phone, password_hash, identity_hash, nickname, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    [email, phone || null, passwordHash, identityHash, nickname, now]
  );
  const result = stmt.run();

  // Log the responder in automatically
  req.session.responderId = result.lastInsertRowid;
  req.session.responderNickname = nickname;

  res.json({
    message: 'Signed up successfully',
    nickname: nickname,
    responderId: req.session.responderId
  });
});

// API: responder login
app.post('/api/responder/login', (req, res) => {
  const { email, password } = req.body;

  if (!email || !password) {
    return res.status(400).json({ error: 'Email and password are required' });
  }

  const row = prepare('SELECT id, email, password_hash, nickname, banned_at, ban_reason FROM responders WHERE email = ?', [email]).get();

  if (!row) {
    return res.status(401).json({ error: 'Invalid email or password' });
  }

  const { id: responderId, password_hash: passwordHash, nickname, banned_at: bannedAt, ban_reason: banReason } = row;

  if (bannedAt) {
    return res.status(403).json({ error: 'Account is banned: ' + (banReason || 'no reason given') });
  }

  const match = bcrypt.compareSync(password, passwordHash);
  if (!match) {
    return res.status(401).json({ error: 'Invalid email or password' });
  }

  req.session.responderId = responderId;
  req.session.responderNickname = nickname;

  res.json({
    message: 'Logged in successfully',
    nickname: nickname,
    responderId: responderId
  });
});

// API: get current logged-in responder info
app.get('/api/responder/me', requireResponder, (req, res) => {
  res.json({
    responderId: req.session.responderId,
    nickname: req.session.responderNickname
  });
});

// API: responder logout
app.post('/api/responder/logout', requireResponder, (req, res) => {
  req.session.destroy((err) => {
    if (err) {
      return res.status(500).json({ error: 'Failed to log out' });
    }
    res.clearCookie('connect.sid');
    res.json({ message: 'Logged out' });
  });
});

// ------------------------------------------------------------
// Asker authentication API
// ------------------------------------------------------------

// Asker sign-up page
app.get('/asker/signup', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'asker-signup.html'));
});

// Asker login page
app.get('/asker/login', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'asker-login.html'));
});

// Asker dashboard page
app.get('/asker/dashboard', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'asker-dashboard.html'));
});

// API: asker sign-up
app.post('/api/asker/signup', async (req, res) => {
  const { email, password, nickname } = req.body;

  if (!email || !password) {
    return res.status(400).json({ error: 'Email and password are required' });
  }

  if (!email.includes('@')) {
    return res.status(400).json({ error: 'Invalid email address' });
  }

  if (password.length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters' });
  }

  // Check if email already exists
  const existingEmail = prepare('SELECT id FROM askers WHERE email = ?', [email]).get();
  if (existingEmail) {
    return res.status(409).json({ error: 'Email already registered' });
  }

  // Hash password with bcrypt
  const passwordHash = bcrypt.hashSync(password, 10);
  const now = new Date().toISOString();

  const stmt = prepare(
    'INSERT INTO askers (email, password_hash, nickname, created_at) VALUES (?, ?, ?, ?)',
    [email, passwordHash, nickname || null, now]
  );
  const result = stmt.run();

  // Log the asker in automatically
  req.session.askerId = result.lastInsertRowid;
  req.session.askerNickname = nickname || null;
  req.session.askerEmail = email;

  res.json({
    message: 'Signed up successfully',
    nickname: req.session.askerNickname,
    askerId: req.session.askerId
  });
});

// API: asker login
app.post('/api/asker/login', (req, res) => {
  const { email, password } = req.body;

  if (!email || !password) {
    return res.status(400).json({ error: 'Email and password are required' });
  }

  const row = prepare('SELECT id, email, password_hash, nickname FROM askers WHERE email = ?', [email]).get();

  if (!row) {
    return res.status(401).json({ error: 'Invalid email or password' });
  }

  const { id: askerId, password_hash: passwordHash, nickname } = row;

  const match = bcrypt.compareSync(password, passwordHash);
  if (!match) {
    return res.status(401).json({ error: 'Invalid email or password' });
  }

  req.session.askerId = askerId;
  req.session.askerNickname = nickname;
  req.session.askerEmail = email;

  res.json({
    message: 'Logged in successfully',
    nickname: nickname,
    askerId: askerId
  });
});

// API: get current logged-in asker info
app.get('/api/asker/me', requireAsker, (req, res) => {
  res.json({
    askerId: req.session.askerId,
    nickname: req.session.askerNickname,
    email: req.session.askerEmail
  });
});

// API: asker logout
app.post('/api/asker/logout', requireAsker, (req, res) => {
  req.session.destroy((err) => {
    if (err) {
      return res.status(500).json({ error: 'Failed to log out' });
    }
    res.clearCookie('connect.sid');
    res.json({ message: 'Logged out' });
  });
});

// API: get this asker's past questions and answers
app.get('/api/asker/questions', requireAsker, (req, res) => {
  const askerId = req.session.askerId;

  const questions = prepare(
    `SELECT id, token, category, age_group, question_text, status, answer_text,
            created_at, answered_at
     FROM askers_questions
     WHERE asker_id = ?
     ORDER BY created_at DESC`,
    [askerId]
  ).all();

  res.json({ questions });
});

/* --------------------------------------------------------------
   Helper: release expired claims (20-minute lock has passed)
   -------------------------------------------------------------- */
function releaseExpiredClaims() {
  const now = new Date().toISOString();

  // Get all active claims that have expired
  const expired = prepare(
    'SELECT id, question_id FROM claims WHERE status = ? AND expires_at < ?',
    ['active', now]
  ).all();

  for (const { id: claimId, question_id: questionId } of expired) {
    // Release the claim
    prepare('UPDATE claims SET status = ? WHERE id = ?', ['released', claimId]).run();

    // Return question to the queue
    prepare(
      'UPDATE askers_questions SET status = ?, responder_id = NULL, claimed_at = NULL WHERE id = ? AND status = ?',
      ['open', questionId, 'claimed']
    ).run();
  }
}

/* --------------------------------------------------------------
   Queue page (responder only)
   -------------------------------------------------------------- */
app.get('/responder/queue', requireResponder, (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'queue.html'));
});

// API: get the live responder queue (open questions only)
app.get('/api/responder/queue', requireResponder, (req, res) => {
  // Release any expired claims before showing the queue
  releaseExpiredClaims();

  const now = new Date().toISOString();

  // Get open questions that are not currently claimed
  const questions = prepare(
    'SELECT id, token, category, age_group, question_text, created_at FROM askers_questions WHERE status = ? ORDER BY created_at ASC',
    ['open']
  ).all();

  res.json({ questions, now });
});

// API: claim a question (20-minute lock)
app.post('/api/claim/:questionId', requireResponder, (req, res) => {
  const responderId = req.session.responderId;
  const questionId = parseInt(req.params.questionId, 10);

  if (isNaN(questionId)) {
    return res.status(400).json({ error: 'Invalid question ID' });
  }

  // Release expired claims first
  releaseExpiredClaims();

  // Check question exists and is open
  const question = prepare(
    'SELECT id, status, responder_id FROM askers_questions WHERE id = ?',
    [questionId]
  ).get();

  if (!question) {
    return res.status(404).json({ error: 'Question not found' });
  }

  if (question.status !== 'open') {
    return res.status(409).json({ error: 'Question is no longer open' });
  }

  // Check responder doesn't already have an active claim on this question
  const existingClaim = prepare(
    'SELECT id FROM claims WHERE question_id = ? AND status = ?',
    [questionId, 'active']
  ).get();

  if (existingClaim) {
    return res.status(409).json({ error: 'Question already claimed by another responder' });
  }

  // Check responder isn't banned
  const responder = prepare(
    'SELECT banned_at FROM responders WHERE id = ?',
    [responderId]
  ).get();

  if (responder && responder.banned_at) {
    return res.status(403).json({ error: 'You are banned from claiming questions' });
  }

  // Create the claim with 20-minute expiry
  const claimedAt = new Date().toISOString();
  const expiresAt = new Date(Date.now() + 20 * 60 * 1000).toISOString();

  const stmt = prepare(
    'INSERT INTO claims (question_id, responder_id, claimed_at, expires_at, status) VALUES (?, ?, ?, ?, ?)',
    [questionId, responderId, claimedAt, expiresAt, 'active']
  );
  const result = stmt.run();

  // Lock the question
  prepare(
    'UPDATE askers_questions SET status = ?, responder_id = ?, claimed_at = ? WHERE id = ? AND status = ?',
    ['claimed', responderId, claimedAt, questionId, 'open']
  ).run();

  res.json({
    message: 'Question claimed',
    claimId: result.lastInsertRowid,
    expiresAt: expiresAt,
    minutes: 20
  });
});

// API: get this responder's active claims
app.get('/api/responder/my-claims', requireResponder, (req, res) => {
  const responderId = req.session.responderId;
  const now = new Date().toISOString();

  releaseExpiredClaims();

  const claims = prepare(
    'SELECT c.id, c.question_id, c.claimed_at, c.expires_at, q.question_text, q.category, q.answer_text, q.status FROM claims c JOIN askers_questions q ON c.question_id = q.id WHERE c.responder_id = ? AND c.status = ?',
    [responderId, 'active']
  ).all();

  res.json({ claims, now });
});

// API: submit an answer for a claimed question
app.post('/api/claim/:questionId/answer', requireResponder, (req, res) => {
  const responderId = req.session.responderId;
  const { answer_text } = req.body;
  const questionId = parseInt(req.params.questionId, 10);

  if (isNaN(questionId)) {
    return res.status(400).json({ error: 'Invalid question ID' });
  }

  if (!answer_text || answer_text.trim().length === 0) {
    return res.status(400).json({ error: 'Answer text is required' });
  }

  releaseExpiredClaims();

  const claim = prepare(
    'SELECT id FROM claims WHERE question_id = ? AND responder_id = ? AND status = ?',
    [questionId, responderId, 'active']
  ).get();

  if (!claim) {
    return res.status(403).json({ error: 'You do not have an active claim on this question' });
  }

  const question = prepare(
    'SELECT id, status, answer_text FROM askers_questions WHERE id = ?',
    [questionId]
  ).get();

  if (!question) {
    return res.status(404).json({ error: 'Question not found' });
  }

  if (question.status === 'answered') {
    return res.status(409).json({ error: 'This question has already been answered' });
  }

  const now = new Date().toISOString();

  prepare(
    'UPDATE askers_questions SET status = ?, answer_text = ?, answered_at = ? WHERE id = ?',
    ['answered', answer_text.trim(), now, questionId]
  ).run();

  prepare(
    'UPDATE claims SET status = ? WHERE id = ?',
    ['completed', claim.id]
  ).run();

  res.json({
    message: 'Answer submitted successfully',
    questionId: questionId,
    answeredAt: now
  });
});
// ------------------------------------------------------------
// Rating API (thumbs up/down on answers)
// ------------------------------------------------------------

// API: rate a question's answer
app.post('/api/question/:id/rate', requireAsker, (req, res) => {
  const askerId = req.session.askerId;
  const questionId = parseInt(req.params.id, 10);
  const { rating } = req.body;

  if (isNaN(questionId)) {
    return res.status(400).json({ error: 'Invalid question ID' });
  }

  if (!rating || !['up', 'down'].includes(rating)) {
    return res.status(400).json({ error: 'Rating must be "up" or "down"' });
  }

  const question = prepare(
    'SELECT id, asker_id, status, answer_text FROM askers_questions WHERE id = ?',
    [questionId]
  ).get();

  if (!question) {
    return res.status(404).json({ error: 'Question not found' });
  }

  if (question.asker_id !== askerId) {
    return res.status(403).json({ error: 'You can only rate your own questions' });
  }

  if (question.status !== 'answered' || !question.answer_text) {
    return res.status(409).json({ error: 'This question has not been answered yet' });
  }

  const existingRating = prepare(
    'SELECT id FROM ratings WHERE question_id = ?',
    [questionId]
  ).get();

  if (existingRating) {
    prepare(
      'UPDATE ratings SET rating = ?, created_at = ? WHERE question_id = ?',
      [rating, new Date().toISOString(), questionId]
    ).run();
  } else {
    const responderRow = prepare(
      'SELECT responder_id FROM askers_questions WHERE id = ?',
      [questionId]
    ).get();
    const responderId = responderRow ? responderRow.responder_id : null;

    prepare(
      'INSERT INTO ratings (question_id, responder_id, rating, created_at) VALUES (?, ?, ?, ?)',
      [questionId, responderId, rating, new Date().toISOString()]
    ).run();
  }

  res.json({ message: 'Rating saved', rating });
});

// API: get rating for a question
app.get('/api/question/:id/rating', (req, res) => {
  const questionId = parseInt(req.params.id, 10);

  if (isNaN(questionId)) {
    return res.status(400).json({ error: 'Invalid question ID' });
  }

  const rating = prepare(
    'SELECT rating FROM ratings WHERE question_id = ?',
    [questionId]
  ).get();

  res.json({ rating: rating ? rating.rating : null });
});

// ------------------------------------------------------------
// Messaging API (follow-up messages between asker and responder)
// ------------------------------------------------------------

// API: get messages for a question
app.get('/api/question/:id/messages', (req, res) => {
  const questionId = parseInt(req.params.id, 10);

  if (isNaN(questionId)) {
    return res.status(400).json({ error: 'Invalid question ID' });
  }

  const messages = prepare(
    'SELECT id, sender_type, message_text, created_at FROM messages WHERE question_id = ? ORDER BY created_at ASC',
    [questionId]
  ).all();

  res.json({ messages });
});

// API: send a message on a question
app.post('/api/question/:id/messages', (req, res) => {
  const questionId = parseInt(req.params.id, 10);
  const { sender_type, message_text } = req.body;

  if (isNaN(questionId)) {
    return res.status(400).json({ error: 'Invalid question ID' });
  }

  if (!sender_type || !['asker', 'responder'].includes(sender_type)) {
    return res.status(400).json({ error: 'sender_type must be "asker" or "responder"' });
  }

  if (!message_text || message_text.trim().length === 0) {
    return res.status(400).json({ error: 'Message text is required' });
  }

  const question = prepare(
    'SELECT id FROM askers_questions WHERE id = ?',
    [questionId]
  ).get();

  if (!question) {
    return res.status(404).json({ error: 'Question not found' });
  }

  const count = prepare(
    'SELECT COUNT(*) as cnt FROM messages WHERE question_id = ? AND sender_type = ?',
    [questionId, sender_type]
  ).get();

  if (count.cnt >= 5) {
    return res.status(403).json({ error: 'Maximum 5 messages per sender reached' });
  }

  const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const recentCount = prepare(
    'SELECT COUNT(*) as cnt FROM messages WHERE question_id = ? AND sender_type = ? AND created_at > ?',
    [questionId, sender_type, dayAgo]
  ).get();

  if (recentCount.cnt >= 5) {
    return res.status(403).json({ error: 'Maximum 5 messages per sender in 24 hours reached' });
  }

  const now = new Date().toISOString();

  prepare(
    'INSERT INTO messages (question_id, sender_type, message_text, created_at) VALUES (?, ?, ?, ?)',
    [questionId, sender_type, message_text.trim(), now]
  ).run();

  res.json({ message: 'Message sent', createdAt: now });
});

/* --------------------------------------------------------------
   Start server
   -------------------------------------------------------------- */
initDb();
app.listen(PORT, () => {
  console.log(`Anonymous Q&A server running at http://localhost:${PORT}`);
});

// Graceful shutdown: close the database
process.on('SIGINT', () => {
  db.close();
  process.exit(0);
});
