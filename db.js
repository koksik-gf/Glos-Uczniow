const fs = require('node:fs');
const path = require('node:path');
const { AsyncLocalStorage } = require('node:async_hooks');

const context = new AsyncLocalStorage();
const databaseUrl = String(process.env.DATABASE_URL || '').trim();
const isPostgres = Boolean(databaseUrl);
const isProduction = process.env.NODE_ENV === 'production';

if (isProduction && !isPostgres) {
  throw new Error('W produkcji wymagany jest DATABASE_URL wskazujący na PostgreSQL. SQLite jest dostępny wyłącznie lokalnie/testowo.');
}

let sqlite = null;
let pool = null;
let sqliteQueue = Promise.resolve();

const SQLITE_SCHEMA = "\nCREATE TABLE IF NOT EXISTS users (\n  id INTEGER PRIMARY KEY AUTOINCREMENT,\n  display_name TEXT NOT NULL,\n  role TEXT NOT NULL CHECK (role IN ('admin','student')),\n  class_name TEXT,\n  email TEXT,\n  login_code TEXT NOT NULL UNIQUE,\n  pin_hash TEXT NOT NULL,\n  active INTEGER NOT NULL DEFAULT 1,\n  failed_attempts INTEGER NOT NULL DEFAULT 0,\n  locked_until INTEGER,\n  credential_rotation_id TEXT,\n  created_at INTEGER NOT NULL DEFAULT (unixepoch())\n);\nCREATE TABLE IF NOT EXISTS council_memberships (\n  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,\n  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),\n  assigned_by INTEGER REFERENCES users(id) ON DELETE SET NULL,\n  assigned_at INTEGER NOT NULL DEFAULT (unixepoch()),\n  revoked_at INTEGER\n);\nCREATE TABLE IF NOT EXISTS sessions (\n  token_hash TEXT PRIMARY KEY,\n  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,\n  expires_at INTEGER NOT NULL,\n  created_at INTEGER NOT NULL DEFAULT (unixepoch())\n);\nCREATE INDEX IF NOT EXISTS sessions_expiry_idx ON sessions(expires_at);\nCREATE TABLE IF NOT EXISTS recovery_tokens (\n  token_hash TEXT PRIMARY KEY,\n  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,\n  purpose TEXT NOT NULL CHECK (purpose IN ('pin_reset')),\n  expires_at INTEGER NOT NULL,\n  used_at INTEGER,\n  created_at INTEGER NOT NULL DEFAULT (unixepoch())\n);\nCREATE INDEX IF NOT EXISTS recovery_tokens_expiry_idx ON recovery_tokens(expires_at);\nCREATE TABLE IF NOT EXISTS recovery_mail_events (\n  id INTEGER PRIMARY KEY AUTOINCREMENT,\n  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,\n  purpose TEXT NOT NULL CHECK (purpose IN ('pin_reset','student_code')),\n  created_at INTEGER NOT NULL DEFAULT (unixepoch())\n);\nCREATE INDEX IF NOT EXISTS recovery_mail_events_user_purpose_idx ON recovery_mail_events(user_id,purpose,created_at);\nCREATE TABLE IF NOT EXISTS recovery_mail_queue (\n  id INTEGER PRIMARY KEY AUTOINCREMENT,\n  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,\n  recipient_email TEXT NOT NULL,\n  base_url TEXT NOT NULL,\n  purpose TEXT NOT NULL CHECK (purpose IN ('pin_reset')),\n  token_ciphertext TEXT,\n  token_iv TEXT,\n  token_tag TEXT,\n  attempts INTEGER NOT NULL DEFAULT 0,\n  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','processing','sent','failed')),\n  available_at INTEGER NOT NULL,\n  locked_until INTEGER,\n  expires_at INTEGER NOT NULL,\n  sent_at INTEGER,\n  last_error TEXT,\n  created_at INTEGER NOT NULL DEFAULT (unixepoch())\n);\nCREATE INDEX IF NOT EXISTS recovery_mail_queue_ready_idx ON recovery_mail_queue(status,available_at,locked_until,expires_at);\nCREATE INDEX IF NOT EXISTS recovery_mail_queue_user_idx ON recovery_mail_queue(user_id,purpose,created_at);\nCREATE TABLE IF NOT EXISTS admin_mfa (\n  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,\n  secret_ciphertext TEXT NOT NULL,\n  secret_iv TEXT NOT NULL,\n  secret_tag TEXT NOT NULL,\n  enabled INTEGER NOT NULL DEFAULT 1,\n  last_used_step INTEGER NOT NULL DEFAULT 0,\n  enabled_at INTEGER NOT NULL,\n  created_at INTEGER NOT NULL DEFAULT (unixepoch())\n);\nCREATE TABLE IF NOT EXISTS admin_mfa_recovery_codes (\n  id INTEGER PRIMARY KEY AUTOINCREMENT,\n  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,\n  code_hash TEXT NOT NULL,\n  used_at INTEGER,\n  created_at INTEGER NOT NULL DEFAULT (unixepoch()),\n  UNIQUE(user_id,code_hash)\n);\nCREATE INDEX IF NOT EXISTS admin_mfa_recovery_user_idx ON admin_mfa_recovery_codes(user_id,used_at);\nCREATE TABLE IF NOT EXISTS admin_mfa_challenges (\n  token_hash TEXT PRIMARY KEY,\n  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,\n  challenge_type TEXT NOT NULL CHECK (challenge_type IN ('login','setup')),\n  secret_ciphertext TEXT,\n  secret_iv TEXT,\n  secret_tag TEXT,\n  expires_at INTEGER NOT NULL,\n  attempts INTEGER NOT NULL DEFAULT 0,\n  created_at INTEGER NOT NULL DEFAULT (unixepoch())\n);\nCREATE INDEX IF NOT EXISTS admin_mfa_challenges_expiry_idx ON admin_mfa_challenges(expires_at);\nCREATE TABLE IF NOT EXISTS surveys (\n  id INTEGER PRIMARY KEY AUTOINCREMENT,\n  title TEXT NOT NULL,\n  description TEXT NOT NULL DEFAULT '',\n  anonymous INTEGER NOT NULL DEFAULT 1,\n  points INTEGER NOT NULL DEFAULT 1 CHECK(points BETWEEN 0 AND 10),\n  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','closed')),\n  questions_json TEXT NOT NULL,\n  created_by INTEGER REFERENCES users(id),\n  created_at INTEGER NOT NULL DEFAULT (unixepoch())\n);\nCREATE TABLE IF NOT EXISTS survey_vote_marks (\n  survey_id INTEGER NOT NULL REFERENCES surveys(id) ON DELETE CASCADE,\n  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,\n  created_at INTEGER NOT NULL DEFAULT (unixepoch()),\n  PRIMARY KEY (survey_id,user_id)\n);\nCREATE TABLE IF NOT EXISTS survey_votes (\n  id INTEGER PRIMARY KEY AUTOINCREMENT,\n  survey_id INTEGER NOT NULL REFERENCES surveys(id) ON DELETE CASCADE,\n  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,\n  answers_json TEXT NOT NULL,\n  created_at INTEGER NOT NULL DEFAULT (unixepoch())\n);\nCREATE TABLE IF NOT EXISTS events (\n  id INTEGER PRIMARY KEY AUTOINCREMENT,\n  title TEXT NOT NULL,\n  date TEXT NOT NULL,\n  time TEXT NOT NULL,\n  place TEXT NOT NULL,\n  description TEXT NOT NULL DEFAULT '',\n  capacity INTEGER NOT NULL DEFAULT 30 CHECK(capacity BETWEEN 1 AND 1000),\n  status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','closed')),\n  feedback_enabled INTEGER NOT NULL DEFAULT 0,\n  created_by INTEGER REFERENCES users(id),\n  created_at INTEGER NOT NULL DEFAULT (unixepoch())\n);\nCREATE TABLE IF NOT EXISTS event_registrations (\n  id INTEGER PRIMARY KEY AUTOINCREMENT,\n  event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,\n  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,\n  created_at INTEGER NOT NULL DEFAULT (unixepoch()),\n  UNIQUE(event_id,user_id)\n);\nCREATE TABLE IF NOT EXISTS event_feedback (\n  id INTEGER PRIMARY KEY AUTOINCREMENT,\n  event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,\n  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,\n  rating INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 5),\n  note TEXT NOT NULL DEFAULT '',\n  created_at INTEGER NOT NULL DEFAULT (unixepoch()),\n  UNIQUE(event_id,user_id)\n);\nCREATE TABLE IF NOT EXISTS feedback_forms (\n  id INTEGER PRIMARY KEY AUTOINCREMENT,\n  title TEXT NOT NULL,\n  description TEXT NOT NULL DEFAULT '',\n  related_event TEXT NOT NULL DEFAULT '',\n  category TEXT NOT NULL DEFAULT 'Konsultacje',\n  is_short INTEGER NOT NULL DEFAULT 0,\n  points INTEGER NOT NULL DEFAULT 2 CHECK(points BETWEEN 0 AND 10),\n  anonymous INTEGER NOT NULL DEFAULT 1,\n  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','closed')),\n  questions_json TEXT NOT NULL,\n  created_by INTEGER REFERENCES users(id),\n  created_at INTEGER NOT NULL DEFAULT (unixepoch())\n);\nCREATE TABLE IF NOT EXISTS feedback_submission_marks (\n  form_id INTEGER NOT NULL REFERENCES feedback_forms(id) ON DELETE CASCADE,\n  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,\n  created_at INTEGER NOT NULL DEFAULT (unixepoch()),\n  PRIMARY KEY (form_id,user_id)\n);\nCREATE TABLE IF NOT EXISTS feedback_responses (\n  id INTEGER PRIMARY KEY AUTOINCREMENT,\n  form_id INTEGER NOT NULL REFERENCES feedback_forms(id) ON DELETE CASCADE,\n  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,\n  rating INTEGER,\n  answers_json TEXT NOT NULL,\n  created_at INTEGER NOT NULL DEFAULT (unixepoch())\n);\nCREATE TABLE IF NOT EXISTS ideas (\n  id INTEGER PRIMARY KEY AUTOINCREMENT,\n  title TEXT NOT NULL,\n  description TEXT NOT NULL,\n  category TEXT NOT NULL DEFAULT 'Inne',\n  status TEXT NOT NULL DEFAULT 'Analizujemy',\n  council_reply TEXT NOT NULL DEFAULT '',\n  user_id INTEGER NOT NULL REFERENCES users(id),\n  created_at INTEGER NOT NULL DEFAULT (unixepoch())\n);\nCREATE TABLE IF NOT EXISTS idea_supports (\n  idea_id INTEGER NOT NULL REFERENCES ideas(id) ON DELETE CASCADE,\n  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,\n  created_at INTEGER NOT NULL DEFAULT (unixepoch()),\n  PRIMARY KEY (idea_id,user_id)\n);\nCREATE TABLE IF NOT EXISTS impacts (\n  id INTEGER PRIMARY KEY AUTOINCREMENT,\n  title TEXT NOT NULL,\n  status TEXT NOT NULL,\n  description TEXT NOT NULL,\n  created_by INTEGER REFERENCES users(id),\n  created_at INTEGER NOT NULL DEFAULT (unixepoch())\n);\nCREATE TABLE IF NOT EXISTS points_log (\n  id INTEGER PRIMARY KEY AUTOINCREMENT,\n  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,\n  action TEXT NOT NULL,\n  points INTEGER NOT NULL,\n  created_at INTEGER NOT NULL DEFAULT (unixepoch())\n);\nCREATE INDEX IF NOT EXISTS points_log_user_idx ON points_log(user_id);\nCREATE TABLE IF NOT EXISTS audit_log (\n  id INTEGER PRIMARY KEY AUTOINCREMENT,\n  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,\n  action TEXT NOT NULL,\n  entity_type TEXT NOT NULL,\n  entity_id INTEGER,\n  details_json TEXT NOT NULL DEFAULT '{}',\n  created_at INTEGER NOT NULL DEFAULT (unixepoch())\n);\n";
const POSTGRES_SCHEMA = "\nCREATE TABLE IF NOT EXISTS users (\n  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,\n  display_name TEXT NOT NULL,\n  role TEXT NOT NULL CHECK (role IN ('admin','student')),\n  class_name TEXT,\n  email TEXT,\n  login_code TEXT NOT NULL UNIQUE,\n  pin_hash TEXT NOT NULL,\n  active INTEGER NOT NULL DEFAULT 1,\n  failed_attempts INTEGER NOT NULL DEFAULT 0,\n  locked_until INTEGER,\n  credential_rotation_id TEXT,\n  created_at INTEGER NOT NULL DEFAULT (EXTRACT(EPOCH FROM CURRENT_TIMESTAMP)::INTEGER)\n);\nCREATE TABLE IF NOT EXISTS council_memberships (\n  user_id BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,\n  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),\n  assigned_by BIGINT REFERENCES users(id) ON DELETE SET NULL,\n  assigned_at INTEGER NOT NULL DEFAULT (EXTRACT(EPOCH FROM CURRENT_TIMESTAMP)::INTEGER),\n  revoked_at INTEGER\n);\nCREATE TABLE IF NOT EXISTS sessions (\n  token_hash TEXT PRIMARY KEY,\n  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,\n  expires_at INTEGER NOT NULL,\n  created_at INTEGER NOT NULL DEFAULT (EXTRACT(EPOCH FROM CURRENT_TIMESTAMP)::INTEGER)\n);\nCREATE INDEX IF NOT EXISTS sessions_expiry_idx ON sessions(expires_at);\nCREATE TABLE IF NOT EXISTS recovery_tokens (\n  token_hash TEXT PRIMARY KEY,\n  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,\n  purpose TEXT NOT NULL CHECK (purpose IN ('pin_reset')),\n  expires_at INTEGER NOT NULL,\n  used_at INTEGER,\n  created_at INTEGER NOT NULL DEFAULT (EXTRACT(EPOCH FROM CURRENT_TIMESTAMP)::INTEGER)\n);\nCREATE INDEX IF NOT EXISTS recovery_tokens_expiry_idx ON recovery_tokens(expires_at);\nCREATE TABLE IF NOT EXISTS recovery_mail_events (\n  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,\n  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,\n  purpose TEXT NOT NULL CHECK (purpose IN ('pin_reset','student_code')),\n  created_at INTEGER NOT NULL DEFAULT (EXTRACT(EPOCH FROM CURRENT_TIMESTAMP)::INTEGER)\n);\nCREATE INDEX IF NOT EXISTS recovery_mail_events_user_purpose_idx ON recovery_mail_events(user_id,purpose,created_at);\nCREATE TABLE IF NOT EXISTS recovery_mail_queue (\n  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,\n  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,\n  recipient_email TEXT NOT NULL,\n  base_url TEXT NOT NULL,\n  purpose TEXT NOT NULL CHECK (purpose IN ('pin_reset')),\n  token_ciphertext TEXT,\n  token_iv TEXT,\n  token_tag TEXT,\n  attempts INTEGER NOT NULL DEFAULT 0,\n  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','processing','sent','failed')),\n  available_at INTEGER NOT NULL,\n  locked_until INTEGER,\n  expires_at INTEGER NOT NULL,\n  sent_at INTEGER,\n  last_error TEXT,\n  created_at INTEGER NOT NULL DEFAULT (EXTRACT(EPOCH FROM CURRENT_TIMESTAMP)::INTEGER)\n);\nCREATE INDEX IF NOT EXISTS recovery_mail_queue_ready_idx ON recovery_mail_queue(status,available_at,locked_until,expires_at);\nCREATE INDEX IF NOT EXISTS recovery_mail_queue_user_idx ON recovery_mail_queue(user_id,purpose,created_at);\nCREATE TABLE IF NOT EXISTS admin_mfa (\n  user_id BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,\n  secret_ciphertext TEXT NOT NULL,\n  secret_iv TEXT NOT NULL,\n  secret_tag TEXT NOT NULL,\n  enabled INTEGER NOT NULL DEFAULT 1,\n  last_used_step BIGINT NOT NULL DEFAULT 0,\n  enabled_at INTEGER NOT NULL,\n  created_at INTEGER NOT NULL DEFAULT (EXTRACT(EPOCH FROM CURRENT_TIMESTAMP)::INTEGER)\n);\nCREATE TABLE IF NOT EXISTS admin_mfa_recovery_codes (\n  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,\n  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,\n  code_hash TEXT NOT NULL,\n  used_at INTEGER,\n  created_at INTEGER NOT NULL DEFAULT (EXTRACT(EPOCH FROM CURRENT_TIMESTAMP)::INTEGER),\n  UNIQUE(user_id,code_hash)\n);\nCREATE INDEX IF NOT EXISTS admin_mfa_recovery_user_idx ON admin_mfa_recovery_codes(user_id,used_at);\nCREATE TABLE IF NOT EXISTS admin_mfa_challenges (\n  token_hash TEXT PRIMARY KEY,\n  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,\n  challenge_type TEXT NOT NULL CHECK (challenge_type IN ('login','setup')),\n  secret_ciphertext TEXT,\n  secret_iv TEXT,\n  secret_tag TEXT,\n  expires_at INTEGER NOT NULL,\n  attempts INTEGER NOT NULL DEFAULT 0,\n  created_at INTEGER NOT NULL DEFAULT (EXTRACT(EPOCH FROM CURRENT_TIMESTAMP)::INTEGER)\n);\nCREATE INDEX IF NOT EXISTS admin_mfa_challenges_expiry_idx ON admin_mfa_challenges(expires_at);\nCREATE TABLE IF NOT EXISTS surveys (\n  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,\n  title TEXT NOT NULL,\n  description TEXT NOT NULL DEFAULT '',\n  anonymous INTEGER NOT NULL DEFAULT 1,\n  points INTEGER NOT NULL DEFAULT 1 CHECK(points BETWEEN 0 AND 10),\n  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','closed')),\n  questions_json TEXT NOT NULL,\n  created_by BIGINT REFERENCES users(id),\n  created_at INTEGER NOT NULL DEFAULT (EXTRACT(EPOCH FROM CURRENT_TIMESTAMP)::INTEGER)\n);\nCREATE TABLE IF NOT EXISTS survey_vote_marks (\n  survey_id BIGINT NOT NULL REFERENCES surveys(id) ON DELETE CASCADE,\n  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,\n  created_at INTEGER NOT NULL DEFAULT (EXTRACT(EPOCH FROM CURRENT_TIMESTAMP)::INTEGER),\n  PRIMARY KEY (survey_id,user_id)\n);\nCREATE TABLE IF NOT EXISTS survey_votes (\n  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,\n  survey_id BIGINT NOT NULL REFERENCES surveys(id) ON DELETE CASCADE,\n  user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,\n  answers_json TEXT NOT NULL,\n  created_at INTEGER NOT NULL DEFAULT (EXTRACT(EPOCH FROM CURRENT_TIMESTAMP)::INTEGER)\n);\nCREATE TABLE IF NOT EXISTS events (\n  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,\n  title TEXT NOT NULL,\n  date TEXT NOT NULL,\n  time TEXT NOT NULL,\n  place TEXT NOT NULL,\n  description TEXT NOT NULL DEFAULT '',\n  capacity INTEGER NOT NULL DEFAULT 30 CHECK(capacity BETWEEN 1 AND 1000),\n  status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','closed')),\n  feedback_enabled INTEGER NOT NULL DEFAULT 0,\n  created_by BIGINT REFERENCES users(id),\n  created_at INTEGER NOT NULL DEFAULT (EXTRACT(EPOCH FROM CURRENT_TIMESTAMP)::INTEGER)\n);\nCREATE TABLE IF NOT EXISTS event_registrations (\n  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,\n  event_id BIGINT NOT NULL REFERENCES events(id) ON DELETE CASCADE,\n  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,\n  created_at INTEGER NOT NULL DEFAULT (EXTRACT(EPOCH FROM CURRENT_TIMESTAMP)::INTEGER),\n  UNIQUE(event_id,user_id)\n);\nCREATE TABLE IF NOT EXISTS event_feedback (\n  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,\n  event_id BIGINT NOT NULL REFERENCES events(id) ON DELETE CASCADE,\n  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,\n  rating INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 5),\n  note TEXT NOT NULL DEFAULT '',\n  created_at INTEGER NOT NULL DEFAULT (EXTRACT(EPOCH FROM CURRENT_TIMESTAMP)::INTEGER),\n  UNIQUE(event_id,user_id)\n);\nCREATE TABLE IF NOT EXISTS feedback_forms (\n  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,\n  title TEXT NOT NULL,\n  description TEXT NOT NULL DEFAULT '',\n  related_event TEXT NOT NULL DEFAULT '',\n  category TEXT NOT NULL DEFAULT 'Konsultacje',\n  is_short INTEGER NOT NULL DEFAULT 0,\n  points INTEGER NOT NULL DEFAULT 2 CHECK(points BETWEEN 0 AND 10),\n  anonymous INTEGER NOT NULL DEFAULT 1,\n  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','closed')),\n  questions_json TEXT NOT NULL,\n  created_by BIGINT REFERENCES users(id),\n  created_at INTEGER NOT NULL DEFAULT (EXTRACT(EPOCH FROM CURRENT_TIMESTAMP)::INTEGER)\n);\nCREATE TABLE IF NOT EXISTS feedback_submission_marks (\n  form_id BIGINT NOT NULL REFERENCES feedback_forms(id) ON DELETE CASCADE,\n  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,\n  created_at INTEGER NOT NULL DEFAULT (EXTRACT(EPOCH FROM CURRENT_TIMESTAMP)::INTEGER),\n  PRIMARY KEY (form_id,user_id)\n);\nCREATE TABLE IF NOT EXISTS feedback_responses (\n  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,\n  form_id BIGINT NOT NULL REFERENCES feedback_forms(id) ON DELETE CASCADE,\n  user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,\n  rating INTEGER,\n  answers_json TEXT NOT NULL,\n  created_at INTEGER NOT NULL DEFAULT (EXTRACT(EPOCH FROM CURRENT_TIMESTAMP)::INTEGER)\n);\nCREATE TABLE IF NOT EXISTS ideas (\n  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,\n  title TEXT NOT NULL,\n  description TEXT NOT NULL,\n  category TEXT NOT NULL DEFAULT 'Inne',\n  status TEXT NOT NULL DEFAULT 'Analizujemy',\n  council_reply TEXT NOT NULL DEFAULT '',\n  user_id BIGINT NOT NULL REFERENCES users(id),\n  created_at INTEGER NOT NULL DEFAULT (EXTRACT(EPOCH FROM CURRENT_TIMESTAMP)::INTEGER)\n);\nCREATE TABLE IF NOT EXISTS idea_supports (\n  idea_id BIGINT NOT NULL REFERENCES ideas(id) ON DELETE CASCADE,\n  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,\n  created_at INTEGER NOT NULL DEFAULT (EXTRACT(EPOCH FROM CURRENT_TIMESTAMP)::INTEGER),\n  PRIMARY KEY (idea_id,user_id)\n);\nCREATE TABLE IF NOT EXISTS impacts (\n  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,\n  title TEXT NOT NULL,\n  status TEXT NOT NULL,\n  description TEXT NOT NULL,\n  created_by BIGINT REFERENCES users(id),\n  created_at INTEGER NOT NULL DEFAULT (EXTRACT(EPOCH FROM CURRENT_TIMESTAMP)::INTEGER)\n);\nCREATE TABLE IF NOT EXISTS points_log (\n  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,\n  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,\n  action TEXT NOT NULL,\n  points INTEGER NOT NULL,\n  created_at INTEGER NOT NULL DEFAULT (EXTRACT(EPOCH FROM CURRENT_TIMESTAMP)::INTEGER)\n);\nCREATE INDEX IF NOT EXISTS points_log_user_idx ON points_log(user_id);\nCREATE TABLE IF NOT EXISTS audit_log (\n  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,\n  user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,\n  action TEXT NOT NULL,\n  entity_type TEXT NOT NULL,\n  entity_id BIGINT,\n  details_json TEXT NOT NULL DEFAULT '{}',\n  created_at INTEGER NOT NULL DEFAULT (EXTRACT(EPOCH FROM CURRENT_TIMESTAMP)::INTEGER)\n);\n\nALTER TABLE users ADD COLUMN IF NOT EXISTS registration_completed_at INTEGER;\nALTER TABLE users ADD COLUMN IF NOT EXISTS credential_rotation_id TEXT;\nCREATE INDEX IF NOT EXISTS users_email_idx ON users(email);\n";

const PIN_RECOVERY_SCHEMA_SQLITE = `
CREATE TABLE IF NOT EXISTS pin_recovery_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  first_name TEXT NOT NULL,
  last_name TEXT NOT NULL,
  class_name TEXT NOT NULL,
  match_status TEXT NOT NULL CHECK (match_status IN ('matched','unmatched','ambiguous')),
  status TEXT NOT NULL CHECK (status IN ('pending','queued','sent','rejected','unmatched','failed','cancelled')),
  notification_status TEXT NOT NULL DEFAULT 'not_queued' CHECK (notification_status IN ('not_queued','queued','sent','failed')),
  created_at_ms INTEGER NOT NULL,
  reviewed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at_ms INTEGER
);
CREATE INDEX IF NOT EXISTS pin_recovery_requests_status_idx ON pin_recovery_requests(status,created_at_ms);
CREATE INDEX IF NOT EXISTS pin_recovery_requests_user_idx ON pin_recovery_requests(user_id,created_at_ms);
CREATE TABLE IF NOT EXISTS pin_recovery_credentials (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  request_id INTEGER NOT NULL REFERENCES pin_recovery_requests(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('pending_delivery','active','used','expired','cancelled','failed','superseded')),
  prior_pin_was_temporary INTEGER NOT NULL DEFAULT 0,
  sent_at_ms INTEGER,
  expires_at_ms INTEGER,
  login_used_at_ms INTEGER,
  updated_at_ms INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS pin_recovery_mail_queue (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  request_id INTEGER NOT NULL REFERENCES pin_recovery_requests(id) ON DELETE CASCADE,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  recipient_email TEXT NOT NULL,
  base_url TEXT NOT NULL,
  mail_type TEXT NOT NULL CHECK (mail_type IN ('admin_notice','student_temporary_pin')),
  pin_ciphertext TEXT,
  pin_iv TEXT,
  pin_tag TEXT,
  pin_hash TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','processing','sent','failed','cancelled')),
  available_at_ms INTEGER NOT NULL,
  locked_until_ms INTEGER,
  expires_at_ms INTEGER NOT NULL,
  sent_at_ms INTEGER,
  last_error TEXT,
  created_at_ms INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS pin_recovery_mail_ready_idx ON pin_recovery_mail_queue(status,available_at_ms,locked_until_ms,expires_at_ms);
CREATE INDEX IF NOT EXISTS pin_recovery_mail_user_idx ON pin_recovery_mail_queue(user_id,mail_type,created_at_ms);
`;

const PIN_RECOVERY_SCHEMA_POSTGRES = `
CREATE TABLE IF NOT EXISTS pin_recovery_requests (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  first_name TEXT NOT NULL,
  last_name TEXT NOT NULL,
  class_name TEXT NOT NULL,
  match_status TEXT NOT NULL CHECK (match_status IN ('matched','unmatched','ambiguous')),
  status TEXT NOT NULL CHECK (status IN ('pending','queued','sent','rejected','unmatched','failed','cancelled')),
  notification_status TEXT NOT NULL DEFAULT 'not_queued' CHECK (notification_status IN ('not_queued','queued','sent','failed')),
  created_at_ms BIGINT NOT NULL,
  reviewed_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at_ms BIGINT
);
CREATE INDEX IF NOT EXISTS pin_recovery_requests_status_idx ON pin_recovery_requests(status,created_at_ms);
CREATE INDEX IF NOT EXISTS pin_recovery_requests_user_idx ON pin_recovery_requests(user_id,created_at_ms);
CREATE TABLE IF NOT EXISTS pin_recovery_credentials (
  user_id BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  request_id BIGINT NOT NULL REFERENCES pin_recovery_requests(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('pending_delivery','active','used','expired','cancelled','failed','superseded')),
  prior_pin_was_temporary INTEGER NOT NULL DEFAULT 0,
  sent_at_ms BIGINT,
  expires_at_ms BIGINT,
  login_used_at_ms BIGINT,
  updated_at_ms BIGINT NOT NULL
);
CREATE TABLE IF NOT EXISTS pin_recovery_mail_queue (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  request_id BIGINT NOT NULL REFERENCES pin_recovery_requests(id) ON DELETE CASCADE,
  user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  recipient_email TEXT NOT NULL,
  base_url TEXT NOT NULL,
  mail_type TEXT NOT NULL CHECK (mail_type IN ('admin_notice','student_temporary_pin')),
  pin_ciphertext TEXT,
  pin_iv TEXT,
  pin_tag TEXT,
  pin_hash TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','processing','sent','failed','cancelled')),
  available_at_ms BIGINT NOT NULL,
  locked_until_ms BIGINT,
  expires_at_ms BIGINT NOT NULL,
  sent_at_ms BIGINT,
  last_error TEXT,
  created_at_ms BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS pin_recovery_mail_ready_idx ON pin_recovery_mail_queue(status,available_at_ms,locked_until_ms,expires_at_ms);
CREATE INDEX IF NOT EXISTS pin_recovery_mail_user_idx ON pin_recovery_mail_queue(user_id,mail_type,created_at_ms);
`;

const AUTO_ID_TABLES = new Set([
  'users', 'recovery_mail_events', 'pin_recovery_requests', 'pin_recovery_mail_queue', 'surveys', 'survey_votes', 'events',
  'event_registrations', 'event_feedback', 'feedback_forms', 'feedback_responses',
  'ideas', 'impacts', 'points_log', 'audit_log',
]);

function toPgPlaceholders(sql) {
  let index = 0;
  return sql.replace(/\?/g, () => '$' + (++index));
}

function withReturningId(sql) {
  const match = sql.match(/^\s*INSERT\s+INTO\s+([a-z_]+)/i);
  if (!match || !AUTO_ID_TABLES.has(match[1].toLowerCase()) || /\bRETURNING\b/i.test(sql)) return sql;
  return sql.trim().replace(/;?\s*$/, '') + ' RETURNING id';
}

async function getSqlite() {
  if (!sqlite) {
    const Database = require('better-sqlite3');
    const dbPath = process.env.DB_PATH || path.join(__dirname, 'data', 'glos.sqlite');
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    sqlite = new Database(dbPath);
    sqlite.pragma('journal_mode = WAL');
    sqlite.pragma('foreign_keys = ON');
    sqlite.pragma('busy_timeout = 5000');
  }
  return sqlite;
}

async function pgQuery(sql, params = []) {
  const client = context.getStore();
  if (client && client.kind === 'postgres-transaction') return client.client.query(sql, params);
  return pool.query(sql, params);
}

async function query(sql, params = [], mode = 'all') {
  if (isPostgres) {
    const pgSql = toPgPlaceholders(sql);
    const result = await pgQuery(mode === 'run' ? withReturningId(pgSql) : pgSql, params);
    if (mode === 'get') return result.rows[0];
    if (mode === 'run') {
      const id = result.rows[0]?.id;
      return { changes: result.rowCount || 0, lastInsertRowid: id == null ? undefined : Number(id) };
    }
    return result.rows;
  }

  const db = await getSqlite();
  const inTransaction = context.getStore()?.kind === 'sqlite-transaction';
  if (!inTransaction) await sqliteQueue;
  const statement = db.prepare(sql);
  if (mode === 'get') return statement.get(...params);
  if (mode === 'run') return statement.run(...params);
  return statement.all(...params);
}

const db = {
  get isPostgres() { return isPostgres; },
  prepare(sql) {
    return {
      get: (...params) => query(sql, params, 'get'),
      all: (...params) => query(sql, params, 'all'),
      run: (...params) => query(sql, params, 'run'),
    };
  },
  async init() {
    if (isPostgres) {
      const { Pool, types } = require('pg');
      types.setTypeParser(20, (value) => { const number = Number(value); return Number.isSafeInteger(number) ? number : value; });
      const ssl = process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: true } : undefined;
      pool = new Pool({
        connectionString: databaseUrl,
        max: Number(process.env.DB_POOL_MAX || 5),
        // Render's private network may close idle TCP sockets. Recycle idle
        // clients promptly and enable TCP keepalive so the first request after
        // a quiet period does not reuse a stale connection.
        idleTimeoutMillis: 10000,
        connectionTimeoutMillis: 10000,
        keepAlive: true,
        keepAliveInitialDelayMillis: 10000,
        ssl,
      });
      pool.on('error', (err) => {
        console.error('[database] Błąd bezczynnego połączenia PostgreSQL:', err.message);
      });
      await pool.query(POSTGRES_SCHEMA);
      await pool.query(PIN_RECOVERY_SCHEMA_POSTGRES);
      await pool.query('ALTER TABLE pin_recovery_credentials ADD COLUMN IF NOT EXISTS login_used_at_ms BIGINT');
      await pool.query('ALTER TABLE sessions ADD COLUMN IF NOT EXISTS must_change_pin INTEGER NOT NULL DEFAULT 0');
      // Reversible admin archive: additive, idempotent migration for existing PostgreSQL databases.
      for (const table of ['surveys', 'events', 'feedback_forms', 'ideas', 'impacts']) {
        await pool.query('ALTER TABLE ' + table + ' ADD COLUMN IF NOT EXISTS archived INTEGER NOT NULL DEFAULT 0');
      }
      await pool.query('SELECT 1');
      return;
    }

    const localDb = await getSqlite();
    localDb.exec(SQLITE_SCHEMA);
    localDb.exec(PIN_RECOVERY_SCHEMA_SQLITE);
    const pinRecoveryColumns = localDb.prepare('PRAGMA table_info(pin_recovery_credentials)').all().map((column) => column.name);
    if (!pinRecoveryColumns.includes('login_used_at_ms')) localDb.exec('ALTER TABLE pin_recovery_credentials ADD COLUMN login_used_at_ms INTEGER');
    const sessionColumns = localDb.prepare('PRAGMA table_info(sessions)').all().map((column) => column.name);
    if (!sessionColumns.includes('must_change_pin')) localDb.exec('ALTER TABLE sessions ADD COLUMN must_change_pin INTEGER NOT NULL DEFAULT 0');
    // SQLite migration is idempotent and preserves all existing survey/event/response records.
    for (const table of ['surveys', 'events', 'feedback_forms', 'ideas', 'impacts']) {
      const columns = localDb.prepare('PRAGMA table_info(' + table + ')').all().map((column) => column.name);
      if (!columns.includes('archived')) localDb.exec('ALTER TABLE ' + table + ' ADD COLUMN archived INTEGER NOT NULL DEFAULT 0');
    }
    const recoveryQueueColumns = localDb.prepare('PRAGMA table_info(recovery_mail_queue)').all().map((column) => column.name);
    if (!recoveryQueueColumns.includes('base_url')) localDb.exec("ALTER TABLE recovery_mail_queue ADD COLUMN base_url TEXT NOT NULL DEFAULT 'https://invalid.invalid'");
    const userColumns = localDb.prepare('PRAGMA table_info(users)').all().map((column) => column.name);
    if (!userColumns.includes('email')) localDb.exec('ALTER TABLE users ADD COLUMN email TEXT');
    if (!userColumns.includes('registration_completed_at')) localDb.exec('ALTER TABLE users ADD COLUMN registration_completed_at INTEGER');
    if (!userColumns.includes('credential_rotation_id')) localDb.exec('ALTER TABLE users ADD COLUMN credential_rotation_id TEXT');
    localDb.exec('CREATE INDEX IF NOT EXISTS users_email_idx ON users(email)');
  },
  async healthCheck() {
    await query('SELECT 1 AS ok', [], 'get');
    return true;
  },
  async lockEventCapacity(eventId) {
    if (!isPostgres) return;
    const client = context.getStore();
    if (!client || client.kind !== 'postgres-transaction') {
      throw new Error('Blokada pojemności wydarzenia wymaga aktywnej transakcji.');
    }
    await client.client.query('SELECT id FROM events WHERE id=$1 FOR UPDATE', [eventId]);
  },
  transaction(callback) {
    const runner = async () => {
      if (isPostgres) {
        const client = await pool.connect();
        try {
          await client.query('BEGIN');
          const result = await context.run({ kind: 'postgres-transaction', client }, callback);
          await client.query('COMMIT');
          return result;
        } catch (err) {
          try { await client.query('ROLLBACK'); } catch (_) {}
          throw err;
        } finally {
          client.release();
        }
      }

      let release;
      const previous = sqliteQueue;
      sqliteQueue = new Promise((resolve) => { release = resolve; });
      await previous;
      const localDb = await getSqlite();
      localDb.exec('BEGIN IMMEDIATE');
      try {
        const result = await context.run({ kind: 'sqlite-transaction' }, callback);
        localDb.exec('COMMIT');
        return result;
      } catch (err) {
        try { localDb.exec('ROLLBACK'); } catch (_) {}
        throw err;
      } finally {
        release();
      }
    };
    runner.immediate = runner;
    return runner;
  },
  async close() {
    if (pool) {
      await pool.end();
      pool = null;
    }
    if (sqlite) {
      sqlite.close();
      sqlite = null;
    }
  },
};

module.exports = db;
