'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

test('SQLite creates additive council memberships without widening or rebuilding users.role', async () => {
  const previous = {
    databaseUrl: process.env.DATABASE_URL,
    dbPath: process.env.DB_PATH,
    nodeEnv: process.env.NODE_ENV,
  };
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'glos-council-sqlite-'));
  process.env.NODE_ENV = 'test';
  delete process.env.DATABASE_URL;
  process.env.DB_PATH = path.join(tempDir, 'roles.sqlite');

  let db;
  try {
    db = require('../db');
    assert.equal(db.isPostgres, false, 'Test musi używać wyłącznie lokalnego SQLite.');
    await db.init();

    const adminId = (await db.prepare(
      "INSERT INTO users(display_name,role,class_name,email,login_code,pin_hash) VALUES(?,'admin',?,?,?,?)"
    ).run('Administrator testowy', null, 'admin@example.test', 'ADM-SQLITE-TEST', 'fake-hash')).lastInsertRowid;

    const studentId = (await db.prepare(
      "INSERT INTO users(display_name,role,class_name,email,login_code,pin_hash) VALUES(?,'student',?,?,?,?)"
    ).run('Uczeń testowy', '1A', null, 'STU-SQLITE-TEST', 'fake-hash')).lastInsertRowid;

    const assignedAt = Math.floor(Date.now() / 1000);
    await db.prepare(
      'INSERT INTO council_memberships(user_id,active,assigned_by,assigned_at) VALUES(?,1,?,?)'
    ).run(studentId, adminId, assignedAt);

    const membership = await db.prepare(
      'SELECT user_id,active,assigned_by,assigned_at,revoked_at FROM council_memberships WHERE user_id=?'
    ).get(studentId);
    assert.equal(Number(membership.user_id), Number(studentId));
    assert.equal(Number(membership.active), 1);
    assert.equal(Number(membership.assigned_by), Number(adminId));
    assert.equal(Number(membership.assigned_at), assignedAt);
    assert.equal(membership.revoked_at, null);

    await db.prepare('UPDATE council_memberships SET active=0,revoked_at=? WHERE user_id=?')
      .run(assignedAt + 1, studentId);
    const revoked = await db.prepare('SELECT active,revoked_at FROM council_memberships WHERE user_id=?').get(studentId);
    assert.equal(Number(revoked.active), 0);
    assert.equal(Number(revoked.revoked_at), assignedAt + 1);

    // Keep the original account role constraint: council membership is a separate relation.
    await assert.rejects(db.prepare(
      "INSERT INTO users(display_name,role,login_code,pin_hash) VALUES(?,'council',?,?)"
    ).run('Nieprawidłowa rola', 'BAD-ROLE', 'fake-hash'), /CHECK constraint failed/);

    // FK behavior is intentionally additive and non-destructive for account history.
    await db.prepare('DELETE FROM users WHERE id=?').run(adminId);
    const afterAdminRemoval = await db.prepare('SELECT assigned_by FROM council_memberships WHERE user_id=?').get(studentId);
    assert.equal(afterAdminRemoval.assigned_by, null, 'Usunięcie administratora przypisującego nie może usunąć konta ucznia.');
    await db.prepare('DELETE FROM users WHERE id=?').run(studentId);
    const afterStudentRemoval = await db.prepare('SELECT user_id FROM council_memberships WHERE user_id=?').get(studentId);
    assert.equal(afterStudentRemoval, undefined, 'Powiązanie powinno podlegać FK ON DELETE CASCADE.');
  } finally {
    if (db) await db.close();
    if (previous.databaseUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = previous.databaseUrl;
    if (previous.dbPath === undefined) delete process.env.DB_PATH;
    else process.env.DB_PATH = previous.dbPath;
    if (previous.nodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previous.nodeEnv;
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});
