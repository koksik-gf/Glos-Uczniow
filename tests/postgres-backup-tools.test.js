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

test('backup utility applies restrictive permissions and owns checksum files before writing', () => {
  const source = fs.readFileSync(backupScript, 'utf8');
  assert.match(source, /process\.umask\(0o077\)/);
  assert.match(source, /fs\.openSync\(checksumPath, 'wx', 0o600\)/);
  assert.ok(source.indexOf('checksumOwned = true') < source.indexOf('fs.writeFileSync(checksumFd'));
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


test('backup utility refuses to run without an exact source database and host allowlist', () => {
  const baseEnv = {
    ...process.env,
    DATABASE_URL: 'postgresql://backup_user:synthetic-backup-password@db.example.test:5432/glos_source_test',
    BACKUP_DIR: path.join(tempDir, 'backup-preflight'),
  };
  const missing = execute(backupScript, [], baseEnv);
  assert.notEqual(missing.status, 0);
  assert.match(missing.stderr, /BACKUP_EXPECTED_DATABASE/);

  const wrongDatabase = execute(backupScript, [], {
    ...baseEnv,
    BACKUP_EXPECTED_DATABASE: 'glos_uczniow',
    BACKUP_EXPECTED_HOST: 'db.example.test',
  });
  assert.notEqual(wrongDatabase.status, 0);
  assert.match(wrongDatabase.stderr, /BACKUP_EXPECTED_DATABASE/);

  const wrongHost = execute(backupScript, [], {
    ...baseEnv,
    BACKUP_EXPECTED_DATABASE: 'glos_source_test',
    BACKUP_EXPECTED_HOST: 'another-host.example.test',
  });
  assert.notEqual(wrongHost.status, 0);
  assert.match(wrongHost.stderr, /BACKUP_EXPECTED_HOST/);
});

test('backup utility clears inherited libpq settings before connecting to the URL-selected source', { skip: process.platform === 'win32' }, () => {
  const fakeBin = path.join(tempDir, 'fake-backup-postgres-tools');
  const outputDir = path.join(tempDir, 'backup-output');
  const capturePath = path.join(tempDir, 'backup-env-capture.json');
  fs.mkdirSync(fakeBin, { recursive: true });
  fs.mkdirSync(outputDir, { recursive: true });

  const fakeTool = `#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const name = path.basename(process.argv[1]);
const capturePath = process.env.CAPTURE_FILE;
let calls = [];
try { calls = JSON.parse(fs.readFileSync(capturePath, 'utf8')); } catch (_) {}
calls.push({
  name,
  pgKeys: Object.keys(process.env).filter((key) => key.startsWith('PG')).sort(),
  env: {
    PGHOST: process.env.PGHOST,
    PGHOSTADDR: process.env.PGHOSTADDR,
    PGPORT: process.env.PGPORT,
    PGUSER: process.env.PGUSER,
    PGPASSWORD: process.env.PGPASSWORD,
    PGDATABASE: process.env.PGDATABASE,
    PGSERVICE: process.env.PGSERVICE,
    PGOPTIONS: process.env.PGOPTIONS,
    PGSSLMODE: process.env.PGSSLMODE,
    PGSSLROOTCERT: process.env.PGSSLROOTCERT
  }
});
fs.writeFileSync(capturePath, JSON.stringify(calls));
if (name === 'pg_dump') {
  const fileIndex = process.argv.indexOf('--file');
  if (fileIndex < 0 || !process.argv[fileIndex + 1]) process.exit(2);
  fs.writeFileSync(process.argv[fileIndex + 1], 'synthetic archive fixture');
} else if (name === 'pg_restore') {
  process.stdout.write('Archive TOC listing\\n');
}
`;

  for (const name of ['pg_dump', 'pg_restore']) {
    const file = path.join(fakeBin, name);
    fs.writeFileSync(file, fakeTool, 'utf8');
    fs.chmodSync(file, 0o755);
  }

  const fakeCaPath = path.join(tempDir, 'synthetic-ca.pem');
  fs.writeFileSync(fakeCaPath, '-----BEGIN CERTIFICATE-----\nSYNTHETIC\n-----END CERTIFICATE-----\n', 'utf8');

  const env = {
    ...process.env,
    PATH: fakeBin + path.delimiter + (process.env.PATH || ''),
    CAPTURE_FILE: capturePath,
    BACKUP_DIR: outputDir,
    BACKUP_SSLROOTCERT: fakeCaPath,
    DATABASE_URL: 'postgresql://backup_user:synthetic-backup-password@db.example.test:5432/glos_source_test',
    BACKUP_EXPECTED_DATABASE: 'glos_source_test',
    BACKUP_EXPECTED_HOST: 'db.example.test',
    PGHOST: 'unexpected.host.invalid',
    PGHOSTADDR: '192.0.2.55',
    PGPORT: '6543',
    PGUSER: 'unexpected-user',
    PGPASSWORD: 'inherited-password-must-not-leak',
    PGDATABASE: 'production',
    PGSERVICE: 'unexpected-service',
    PGSERVICEFILE: '/tmp/unexpected-pg-service.conf',
    PGPASSFILE: '/tmp/unexpected-pgpass',
    PGOPTIONS: '-c search_path=public,untrusted',
    PGSSLMODE: 'disable',
  };

  const result = execute(backupScript, [], env);
  assert.equal(result.status, 0, result.stderr || result.stdout);

  const calls = JSON.parse(fs.readFileSync(capturePath, 'utf8'));
  assert.equal(calls.length, 2);
  const expectedPgKeys = ['PGDATABASE', 'PGHOST', 'PGPASSWORD', 'PGPORT', 'PGSSLMODE', 'PGSSLROOTCERT', 'PGUSER'];
  for (const call of calls) {
    assert.deepEqual(call.pgKeys, expectedPgKeys);
    assert.equal(call.env.PGHOST, 'db.example.test');
    assert.equal(call.env.PGHOSTADDR, undefined);
    assert.equal(call.env.PGPORT, '5432');
    assert.equal(call.env.PGUSER, 'backup_user');
    assert.equal(call.env.PGPASSWORD, 'synthetic-backup-password');
    assert.equal(call.env.PGDATABASE, 'glos_source_test');
    assert.equal(call.env.PGSERVICE, undefined);
    assert.equal(call.env.PGOPTIONS, undefined);
    assert.equal(call.env.PGSSLMODE, 'verify-full');
    assert.equal(call.env.PGSSLROOTCERT, fakeCaPath);
  }

  // A second invocation must produce a distinct filename and keep the first backup intact.
  const secondResult = execute(backupScript, [], env);
  assert.equal(secondResult.status, 0, secondResult.stderr || secondResult.stdout);

  const artifacts = fs.readdirSync(outputDir);
  assert.equal(artifacts.filter((name) => name.endsWith('.dump')).length, 2);
  assert.equal(artifacts.filter((name) => name.endsWith('.dump.sha256')).length, 2);
});

test('backup utility refuses to run without a valid CA certificate file', () => {
  const baseEnv = {
    ...process.env,
    DATABASE_URL: 'postgresql://backup_user:synthetic-backup-password@db.example.test:5432/glos_source_test',
    BACKUP_EXPECTED_DATABASE: 'glos_source_test',
    BACKUP_EXPECTED_HOST: 'db.example.test',
    BACKUP_DIR: path.join(tempDir, 'backup-ca-preflight'),
  };
  delete baseEnv.BACKUP_SSLROOTCERT;
  delete baseEnv.PGSSLROOTCERT;

  const missing = execute(backupScript, [], baseEnv);
  assert.notEqual(missing.status, 0);
  assert.match(missing.stderr, /BACKUP_SSLROOTCERT/);

  const nonexistent = execute(backupScript, [], {
    ...baseEnv,
    BACKUP_SSLROOTCERT: path.join(tempDir, 'does-not-exist-ca.pem'),
  });
  assert.notEqual(nonexistent.status, 0);
  assert.match(nonexistent.stderr, /nie istnieje/);
});

test('restore utility preflight checks non-system schemas for tables, views, sequences, functions, and types', () => {
  const source = fs.readFileSync(restoreScript, 'utf8');
  assert.match(source, /pg_namespace/);\n  assert.match(source, /pg_class/);\n  assert.match(source, /'public'/);
  assert.match(source, /pg_proc/);
  assert.match(source, /pg_type/);
  assert.match(source, /pg_depend/);
  assert.match(source, /'pg_catalog', 'information_schema', 'pg_toast'/);
  assert.match(source, /relkind IN \('r', 'p', 'v', 'm', 'f', 'S'\)/);
  assert.match(source, /pg!_temp!_%' ESCAPE '!'/);
  assert.match(source, /pg_toast!_temp!_%' ESCAPE '!'/);
});

test('restore utility maps a local URL to individual libpq connection parameters', () => {
  const source = fs.readFileSync(restoreScript, 'utf8');
  assert.match(source, /PGHOST:\s*hostname/);
  assert.match(source, /PGPORT:\s*target\.port/);
  assert.match(source, /PGUSER:\s*decodeURIComponent\(target\.username\)/);
  assert.match(source, /PGDATABASE:\s*databaseName/);
  assert.doesNotMatch(source, /PGDATABASE:\s*restoreUrl/);
});

test('restore utility supplies an explicit database target and never drops existing objects', () => {
  const source = fs.readFileSync(restoreScript, 'utf8');
  assert.match(source, /'--dbname',\s*databaseName/);
  assert.doesNotMatch(source, /'--clean'/);
  assert.doesNotMatch(source, /DROP\s+(TABLE|DATABASE|SCHEMA|OWNED)/i);
});

test('restore utility clears inherited libpq variables before connecting to the local target', { skip: process.platform === 'win32' }, () => {
  const dumpPath = fixtureBackup();
  const fakeBin = path.join(tempDir, 'fake-postgres-tools');
  const capturePath = path.join(tempDir, 'restore-env-capture.json');
  fs.mkdirSync(fakeBin, { recursive: true });

  const fakeTool = `#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const name = path.basename(process.argv[1]);
const capturePath = process.env.CAPTURE_FILE;
let calls = [];
try { calls = JSON.parse(fs.readFileSync(capturePath, 'utf8')); } catch (_) {}
calls.push({
  name,
  env: {
    PGHOST: process.env.PGHOST,
    PGPORT: process.env.PGPORT,
    PGUSER: process.env.PGUSER,
    PGDATABASE: process.env.PGDATABASE,
    PGPASSWORD: process.env.PGPASSWORD,
    PGSERVICE: process.env.PGSERVICE,
    PGOPTIONS: process.env.PGOPTIONS,
    PGSSLMODE: process.env.PGSSLMODE
  }
});
fs.writeFileSync(capturePath, JSON.stringify(calls));
if (name === 'psql') {
  const psqlCalls = calls.filter((entry) => entry.name === 'psql').length;
  process.stdout.write(psqlCalls === 1 ? '0\\n' : '22|1|0\\n');
}
`;

  for (const name of ['psql', 'pg_restore']) {
    const file = path.join(fakeBin, name);
    fs.writeFileSync(file, fakeTool, 'utf8');
    fs.chmodSync(file, 0o755);
  }

  const env = {
    ...process.env,
    PATH: fakeBin + path.delimiter + (process.env.PATH || ''),
    CAPTURE_FILE: capturePath,
    RESTORE_DATABASE_URL: 'postgresql://restore_user@127.0.0.1:5433/glos_restore_test',
    PGPASSWORD: 'inherited-password-must-not-leak',
    PGHOST: 'unexpected.remote.invalid',
    PGPORT: '6543',
    PGUSER: 'unexpected-user',
    PGDATABASE: 'production',
    PGSERVICE: 'unexpected-service',
    PGOPTIONS: '-c search_path=public,untrusted',
  };

  const result = execute(restoreScript, [dumpPath], env);
  assert.equal(result.status, 0, result.stderr || result.stdout);
  const calls = JSON.parse(fs.readFileSync(capturePath, 'utf8'));
  assert.equal(calls.length, 3);

  for (const call of calls) {
    assert.equal(call.env.PGHOST, '127.0.0.1');
    assert.equal(call.env.PGPORT, '5433');
    assert.equal(call.env.PGUSER, 'restore_user');
    assert.equal(call.env.PGDATABASE, 'glos_restore_test');
    assert.equal(call.env.PGPASSWORD, undefined);
    assert.equal(call.env.PGSERVICE, undefined);
    assert.equal(call.env.PGOPTIONS, undefined);
    assert.equal(call.env.PGSSLMODE, 'disable');
  }
});

test('restore utility verifies all 22 PostgreSQL tables, including administrator MFA', () => {
  const source = fs.readFileSync(restoreScript, 'utf8');
  const expectedTables = source.match(/const EXPECTED_TABLES = \[([\s\S]*?)\];/);
  assert.ok(expectedTables, 'EXPECTED_TABLES must be present in the restore verifier');
  assert.equal((expectedTables[1].match(/'[^']+'/g) || []).length, 22);
  for (const table of ['admin_mfa', 'admin_mfa_recovery_codes', 'admin_mfa_challenges']) {
    assert.ok(expectedTables[1].includes("'" + table + "'"), 'Missing required table: ' + table);
  }
});

test('backup utility refuses to run without DATABASE_URL', () => {
  const env = { ...process.env };
  delete env.DATABASE_URL;
  delete env.RESTORE_DATABASE_URL;

  const result = execute(backupScript, [], env);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Brak DATABASE_URL/);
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

test('restore utility rejects a database name that could override the checked target', () => {
  const dumpPath = fixtureBackup();
  const env = {
    ...process.env,
    RESTORE_DATABASE_URL: 'postgresql://test:test@127.0.0.1:5433/glos_restore_test%3Fhost%3Dremote.example',
  };
  const result = execute(restoreScript, [dumpPath], env);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /prostym identyfikatorem PostgreSQL/);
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
