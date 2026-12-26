'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { Client } = require('pg');
const { test } = require('node:test');
const { PREFLIGHT_SQL } = require('../scripts/verify-postgres-backup');

const connectionUrl = String(process.env.POSTGRES_BACKUP_PREFLIGHT_TEST_URL || '').trim();
const projectRoot = path.resolve(__dirname, '..');
const restoreScript = path.join(projectRoot, 'scripts', 'verify-postgres-backup.js');

test('restore preflight accepts an empty PostgreSQL database and rejects user objects without invoking pg_restore', {
  skip: !connectionUrl || process.platform === 'win32',
  timeout: 90000,
}, async (t) => {
  const client = new Client({ connectionString: connectionUrl });
  const parsedUrl = new URL(connectionUrl);
  const restoreUrl = new URL(connectionUrl);
  restoreUrl.hostname = '127.0.0.1';
  const nonce = crypto.randomBytes(6).toString('hex');
  const schemaName = 'restore_preflight_' + nonce;
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'glos-restore-preflight-'));
  const fakeBin = path.join(tempDir, 'bin');
  const markerPath = path.join(tempDir, 'pg-restore-was-called');
  const dumpPath = path.join(tempDir, 'synthetic.dump');

  function quoteIdent(value) {
    return '"' + String(value).replace(/"/g, '""') + '"';
  }

  function runVerifier() {
    try { fs.unlinkSync(markerPath); } catch (_) {}
    const env = {
      ...process.env,
      PATH: fakeBin + path.delimiter + (process.env.PATH || ''),
      RESTORE_DATABASE_URL: restoreUrl.toString(),
      RESTORE_PREFLIGHT_MARKER: markerPath,
      PGPASSWORD: 'must-not-be-inherited',
    };
    return spawnSync(process.execPath, [restoreScript, dumpPath], {
      cwd: projectRoot,
      env,
      encoding: 'utf8',
      timeout: 15000,
    });
  }

  function assertRejectedBeforeRestore(result, label) {
    assert.notEqual(result.status, 0, label + ': the restore utility must reject the target');
    assert.match(
      String(result.stderr || ''),
      /lokalna baza testowa nie jest pusta/,
      label + ': expected the non-empty target refusal'
    );
    assert.equal(fs.existsSync(markerPath), false, label + ': pg_restore must not be invoked');
  }

  await client.connect();
  fs.mkdirSync(fakeBin, { recursive: true });
  fs.writeFileSync(dumpPath, 'synthetic archive; pg_restore is deliberately mocked');
  const digest = crypto.createHash('sha256').update(fs.readFileSync(dumpPath)).digest('hex');
  fs.writeFileSync(dumpPath + '.sha256', digest + '  synthetic.dump\n');

  const fakeRestore = String.raw`#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
fs.writeFileSync(process.env.RESTORE_PREFLIGHT_MARKER, 'called');
process.exit(23);
`;
  const fakeRestorePath = path.join(fakeBin, 'pg_restore');
  fs.writeFileSync(fakeRestorePath, fakeRestore, 'utf8');
  fs.chmodSync(fakeRestorePath, 0o755);

  try {
    const initial = await client.query(PREFLIGHT_SQL);
    assert.equal(Number(initial.rows[0].total), 0, 'a newly created test database must be empty');

    // Empty target passes preflight: the deliberately failing fake pg_restore proves
    // execution reached the restore stage without changing the database.
    const emptyResult = runVerifier();
    assert.notEqual(emptyResult.status, 0);
    assert.match(
      String(emptyResult.stderr || ''),
      /pg_restore zakończył się niepowodzeniem/,
      'an empty target must pass preflight and reach pg_restore'
    );
    assert.equal(fs.existsSync(markerPath), true, 'pg_restore mock should run only after an empty preflight');

    const cases = [
      {
        name: 'empty user schema',
        create: () => client.query('CREATE SCHEMA ' + quoteIdent(schemaName)),
        exists: () => client.query('SELECT 1 FROM pg_namespace WHERE nspname=$1', [schemaName]),
        cleanup: () => client.query('DROP SCHEMA IF EXISTS ' + quoteIdent(schemaName) + ' CASCADE'),
      },
      {
        name: 'view in public schema',
        create: () => client.query('CREATE VIEW public.' + quoteIdent('preflight_view_' + nonce) + ' AS SELECT 1'),
        exists: () => client.query('SELECT 1 FROM pg_views WHERE schemaname=$1 AND viewname=$2', ['public', 'preflight_view_' + nonce]),
        cleanup: () => client.query('DROP VIEW IF EXISTS public.' + quoteIdent('preflight_view_' + nonce)),
      },
      {
        name: 'sequence in public schema',
        create: () => client.query('CREATE SEQUENCE public.' + quoteIdent('preflight_sequence_' + nonce)),
        exists: () => client.query('SELECT 1 FROM pg_sequences WHERE schemaname=$1 AND sequencename=$2', ['public', 'preflight_sequence_' + nonce]),
        cleanup: () => client.query('DROP SEQUENCE IF EXISTS public.' + quoteIdent('preflight_sequence_' + nonce)),
      },
      {
        name: 'function in public schema',
        create: () => client.query('CREATE FUNCTION public.' + quoteIdent('preflight_function_' + nonce) + '() RETURNS integer LANGUAGE sql IMMUTABLE AS $$ SELECT 1 $$'),
        exists: () => client.query('SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname=$1 AND p.proname=$2', ['public', 'preflight_function_' + nonce]),
        cleanup: () => client.query('DROP FUNCTION IF EXISTS public.' + quoteIdent('preflight_function_' + nonce) + '()'),
      },
      {
        name: 'user-defined type in public schema',
        create: () => client.query('CREATE TYPE public.' + quoteIdent('preflight_type_' + nonce) + " AS ENUM ('synthetic')"),
        exists: () => client.query('SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace WHERE n.nspname=$1 AND t.typname=$2', ['public', 'preflight_type_' + nonce]),
        cleanup: () => client.query('DROP TYPE IF EXISTS public.' + quoteIdent('preflight_type_' + nonce)),
      },
      {
        name: 'view in another schema',
        create: async () => {
          await client.query('CREATE SCHEMA ' + quoteIdent(schemaName));
          await client.query('CREATE VIEW ' + quoteIdent(schemaName) + '.preflight_view AS SELECT 1');
        },
        exists: () => client.query('SELECT 1 FROM pg_views WHERE schemaname=$1 AND viewname=$2', [schemaName, 'preflight_view']),
        cleanup: () => client.query('DROP SCHEMA IF EXISTS ' + quoteIdent(schemaName) + ' CASCADE'),
      },
    ];

    for (const item of cases) {
      await t.test(item.name, async () => {
        await item.cleanup();
        await item.create();
        try {
          const refusal = runVerifier();
          assertRejectedBeforeRestore(refusal, item.name);
          const stillThere = await item.exists();
          assert.equal(stillThere.rowCount, 1, item.name + ': the pre-existing object must remain unchanged');
        } finally {
          await item.cleanup();
        }
      });
    }
  } finally {
    await client.query('DROP SCHEMA IF EXISTS ' + quoteIdent(schemaName) + ' CASCADE').catch(() => {});
    await client.end();
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});
