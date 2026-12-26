'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'glos-sqlite-migration-'));
const legacyPath = path.join(tempDir, 'legacy.sqlite');
const freshPath = path.join(tempDir, 'fresh.sqlite');

process.env.NODE_ENV = 'test';
delete process.env.DATABASE_URL;
process.env.DB_PATH = legacyPath;

// Recreate the queue table as it existed before base_url was introduced.
// db.init() must add the new column without losing the queued recovery record.
const Database = require('better-sqlite3');
const legacyDb = new Database(legacyPath);
legacyDb.exec(`
  CREATE TABLE recovery_mail_queue (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    recipient_email TEXT NOT NULL,
    purpose TEXT NOT NULL,
    token_ciphertext TEXT,
    token_iv TEXT,
    token_tag TEXT,
    attempts INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'queued',
    available_at INTEGER NOT NULL,
    locked_until INTEGER,
    expires_at INTEGER NOT NULL,
    sent_at INTEGER,
    last_error TEXT,
    created_at INTEGER NOT NULL DEFAULT (unixepoch())
  );
`);
legacyDb.prepare(
  'INSERT INTO recovery_mail_queue(user_id,recipient_email,purpose,available_at,expires_at) VALUES(?,?,?,?,?)'
).run(1, 'preserved@example.test', 'pin_reset', 100, 200);
legacyDb.close();

const db = require('../db');

async function columnNames(table) {
  const columns = await db.prepare('PRAGMA table_info(' + table + ')').all();
  return new Set(columns.map((column) => column.name));
}

test('SQLite: legacy migration preserves queue rows and fresh database initializes', async () => {
  try {
    assert.equal(db.isPostgres, false);

    await db.init();
    await db.healthCheck();

    const migratedQueueColumns = await columnNames('recovery_mail_queue');
    assert.ok(migratedQueueColumns.has('base_url'), 'legacy queue must gain base_url');
    const preservedJob = await db.prepare(
      'SELECT recipient_email,base_url FROM recovery_mail_queue WHERE id=?'
    ).get(1);
    assert.equal(preservedJob.recipient_email, 'preserved@example.test');
    assert.equal(preservedJob.base_url, 'https://invalid.invalid');

    const userColumns = await columnNames('users');
    for (const column of ['email', 'registration_completed_at', 'credential_rotation_id']) {
      assert.ok(userColumns.has(column), 'users migration must add ' + column);
    }

    for (const table of ['surveys', 'events', 'feedback_forms', 'ideas', 'impacts']) {
      assert.ok((await columnNames(table)).has('archived'), table + ' must have the archived flag');
    }

    await db.close();
    process.env.DB_PATH = freshPath;

    await db.init();
    const writer = new Database(freshPath);
    try {
      writer.exec('BEGIN IMMEDIATE');
      await assert.rejects(db.transaction(async () => {})(), { code: 'SQLITE_BUSY' });
    } finally {
      writer.close();
    }
    await db.healthCheck();
    await db.transaction(async () => {
      await db.prepare('CREATE TABLE after_busy(id INTEGER)').run();
    })();
    assert.equal(db.isPostgres, false);
    assert.ok((await columnNames('recovery_mail_queue')).has('base_url'), 'fresh SQLite schema must include base_url');
    for (const table of ['surveys', 'events', 'feedback_forms', 'ideas', 'impacts']) {
      assert.ok((await columnNames(table)).has('archived'), 'fresh schema must include archived on ' + table);
    }
  } finally {
    await db.close().catch(() => {});
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});
