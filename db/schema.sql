-- Anonymous Q&A MVP database schema
-- Compatible with SQLite (sql.js locally, PostgreSQL later)

-- Questions submitted by anonymous askers
CREATE TABLE IF NOT EXISTS askers_questions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    token TEXT UNIQUE NOT NULL,
    category TEXT NOT NULL,
    age_group TEXT NOT NULL CHECK (age_group IN ('under_18','over_18')),
    question_text TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','claimed','answered','closed','expired')),
    crisis_flag INTEGER DEFAULT 0,
    medical_legal_financial INTEGER DEFAULT 0,
    responder_id INTEGER,
    claimed_at TEXT,
    answer_text TEXT,
    answered_at TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (responder_id) REFERENCES responders(id)
);

-- Verified responders (anonymous to askers)
CREATE TABLE IF NOT EXISTS responders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT UNIQUE NOT NULL,
    phone TEXT,
    password_hash TEXT NOT NULL,
    identity_hash TEXT UNIQUE NOT NULL,
    nickname TEXT UNIQUE NOT NULL,
    level TEXT NOT NULL DEFAULT 'New' CHECK (level IN ('New','Trusted','Top Responder')),
    is_online INTEGER DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    banned_at TEXT,
    ban_reason TEXT
);

-- Permanent bans tied to private identity, not just account
CREATE TABLE IF NOT EXISTS bans (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    identity_hash TEXT NOT NULL,
    responder_id INTEGER,
    reason TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    permanent INTEGER DEFAULT 1,
    FOREIGN KEY (responder_id) REFERENCES responders(id)
);

-- 20-minute claim locks
CREATE TABLE IF NOT EXISTS claims (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    question_id INTEGER NOT NULL,
    responder_id INTEGER NOT NULL,
    claimed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    expires_at TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','released','completed')),
    FOREIGN KEY (question_id) REFERENCES askers_questions(id),
    FOREIGN KEY (responder_id) REFERENCES responders(id)
);

-- Limited follow-up messages (max 5 each, 24-hour window)
CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    question_id INTEGER NOT NULL,
    sender_type TEXT NOT NULL CHECK (sender_type IN ('asker','responder')),
    message_text TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (question_id) REFERENCES askers_questions(id)
);

-- Thumbs up / down on answers
CREATE TABLE IF NOT EXISTS ratings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    question_id INTEGER NOT NULL UNIQUE,
    responder_id INTEGER NOT NULL,
    rating TEXT NOT NULL CHECK (rating IN ('up','down')),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (question_id) REFERENCES askers_questions(id),
    FOREIGN KEY (responder_id) REFERENCES responders(id)
);

-- Reports saved for admin review
CREATE TABLE IF NOT EXISTS reports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    question_id INTEGER,
    message_id INTEGER,
    reporter_type TEXT NOT NULL CHECK (reporter_type IN ('asker','responder','admin')),
    reason TEXT NOT NULL,
    content_snapshot TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','reviewed')),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (question_id) REFERENCES askers_questions(id),
    FOREIGN KEY (message_id) REFERENCES messages(id)
);

-- Asker accounts (people who ask questions)
CREATE TABLE IF NOT EXISTS askers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    nickname TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_questions_token ON askers_questions(token);
CREATE INDEX IF NOT EXISTS idx_questions_status ON askers_questions(status);
CREATE INDEX IF NOT EXISTS idx_questions_category ON askers_questions(category);
CREATE INDEX IF NOT EXISTS idx_questions_created_at ON askers_questions(created_at);
CREATE INDEX IF NOT EXISTS idx_claims_question ON claims(question_id);
CREATE INDEX IF NOT EXISTS idx_claims_responder ON claims(responder_id);
CREATE INDEX IF NOT EXISTS idx_messages_question ON messages(question_id);
CREATE INDEX IF NOT EXISTS idx_reports_status ON reports(status);
CREATE INDEX IF NOT EXISTS idx_responders_email ON responders(email);
CREATE INDEX IF NOT EXISTS idx_responders_nickname ON responders(nickname);
