'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { test, after } = require('node:test');

const projectRoot = path.resolve(__dirname, '..');
const backupScript = path.join(projectRoot, 'scripts', 'backup-postgres.js');
const restoreScript = path.join(projectRoot, 'scripts', 'verify-postgres-backup.js');
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'glos-backup-guard-'));

after(() => {
  fs.rmSync(tempDir, { recursive: true, force: true });
});

function execute(script, args, env) {
  return spawnSync(process.execPath, [script, ...args], {
    cwd: projectRoot,
    env,
    encoding: 'utf8',
    timeout: 10000,
  });
}

function fixtureBackup() {
  const dumpPath = path.join(tempDir, 'fixture.dump');
  fs.writeFileSync(dumpPath, 'not a real archive; it is only used to test preflight guards');
  const digest = crypto.createHash('sha256').update(fs.readFileSync(dumpPath)).digest('hex');
  fs.writeFileSync(dumpPath + '.sha256', digest + '  fixture.dump\n');
  return dumpPath;
}

test('backup utility applies a restrictive umask before creating the dump', () => {
  const source = fs.readFileSync(backupScript, 'utf8');
  assert.match(source, /process\.umask\(0o077\)/);
});

test('backup utility maps the external URL to individual libpq connection parameters', () => {
  const source = fs.readFileSync(backupScript, 'utf8');
  assert.match(source, /PGHOST:\s*connection\.host/);
  assert.match(source, /PGPORT:\s*connection\.port/);
  assert.match(source, /PGUSER:\s*connection\.user/);
  assert.match(source, /PGPASSWORD:\s*connection\.password/);
  assert.match(source, /PGDATABASE:\s*connection\.database/);
  assert.doesNotMatch(source, /PGDATABASE:\s*databaseUrl/);
});

test('restore utility maps a local URL to individual libpq connection parameters', () => {
  const source = fs.readFileSync(restoreScript, 'utf8');
  assert.match(source, /PGHOST:\s*hostname/);
  assert.match(source, /PGPORT:\s*target\.port/);
  assert.match(source, /PGUSER:\s*decodeURIComponent\(target\.username\)/);
  assert.match(source, /PGDATABASE:\s*databaseName/);
  assert.doesNotMatch(source, /PGDATABASE:\s*restoreUrl/);
});

test('restore utility verifies all current tables including council and PIN recovery', () => {
  const source = fs.readFileSync(restoreScript, 'utf8');
  const match = source.match(/const EXPECTED_TABLES = \[([\s\S]*?)\n\];/);
  assert.ok(match, 'Expected table inventory must be explicit.');
  const actual = [...match[1].matchAll(/'([a-z0-9_]+)'/g)].map(item => item[1]).sort();
  const expected = [
    'admin_mfa','admin_mfa_challenges','admin_mfa_recovery_codes','audit_log','council_memberships',
    'event_feedback','event_registrations','events','feedback_forms','feedback_responses','feedback_submission_marks',
    'idea_supports','ideas','impacts','pin_recovery_credentials','pin_recovery_mail_queue','pin_recovery_requests',
    'points_log','recovery_mail_events','recovery_mail_queue','recovery_tokens','sessions','survey_vote_marks',
    'survey_votes','surveys','users',
  ].sort();
  assert.deepEqual(actual, expected);
});

test('restore utility supplies an explicit database target and never drops existing objects', () => {
  const source = fs.readFileSync(restoreScript, 'utf8');
  assert.match(source, /'--dbname',\s*databaseName/);
  assert.doesNotMatch(source, /'--clean'/);
  assert.doesNotMatch(source, /DROP\s+(TABLE|DATABASE|SCHEMA|OWNED)/i);
});

test('backup utility refuses to run without DATABASE_URL', () => {
  const env = { ...process.env };
  delete env.DATABASE_URL;
  delete env.RESTORE_DATABASE_URL;

  const result = execute(backupScript, [], env);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Brak DATABASE_URL/);
});

test('PostgreSQL client child processes receive only an allow-listed environment', () => {
  for (const scriptPath of [backupScript, restoreScript]) {
    const source = fs.readFileSync(scriptPath, 'utf8');
    assert.match(source, /function safeClientEnvironment\(\)/);
    assert.match(source, /\.\.\.safeClientEnvironment\(\)/);
    assert.doesNotMatch(source, /\.\.\.process\.env/);
  }
  const restoreSource = fs.readFileSync(restoreScript, 'utf8');
  assert.equal((restoreSource.match(/'--no-password'/g) || []).length, 3,
    'psql preflight, psql verification and pg_restore must not prompt for passwords.');
});

test('restore utility refuses a remote PostgreSQL host', () => {
  const dumpPath = fixtureBackup();
  const env = {
    ...process.env,
    RESTORE_DATABASE_URL: 'postgresql://test:test@db.example.invalid/glos_restore_test',
  };

  const result = execute(restoreScript, [dumpPath], env);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /wyłącznie na localhost/);
});

test('restore utility refuses a local database without test in its name', () => {
  const dumpPath = fixtureBackup();
  const env = {
    ...process.env,
    RESTORE_DATABASE_URL: 'postgresql://test:test@127.0.0.1:5433/glos_production',
  };

  const result = execute(restoreScript, [dumpPath], env);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /musi zawierać słowo/);
});

test('restore utility refuses a backup with an invalid SHA-256 checksum', () => {
  const dumpPath = fixtureBackup();
  fs.writeFileSync(dumpPath + '.sha256', '0'.repeat(64) + '  fixture.dump\n');
  const env = {
    ...process.env,
    RESTORE_DATABASE_URL: 'postgresql://test:test@127.0.0.1:5433/glos_restore_test',
  };

  const result = execute(restoreScript, [dumpPath], env);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Suma SHA-256 nie zgadza się/);
});
