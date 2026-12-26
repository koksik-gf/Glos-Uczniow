'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { test } = require('node:test');

const projectRoot = path.resolve(__dirname, '..');
const backupScript = path.join(projectRoot, 'scripts', 'backup-postgres.js');
const connectionUrl = String(process.env.POSTGRES_BACKUP_TLS_TEST_URL || '').trim();
const trustedCa = String(process.env.POSTGRES_BACKUP_TLS_TEST_CA || '').trim();
const untrustedCa = String(process.env.POSTGRES_BACKUP_TLS_TEST_UNTRUSTED_CA || '').trim();

test('pg_dump verifies a real PostgreSQL TLS certificate and hostname', {
  skip: !connectionUrl || !trustedCa || !untrustedCa,
  timeout: 90000,
}, () => {
  const sourceUrl = new URL(connectionUrl);
  const databaseName = decodeURIComponent(sourceUrl.pathname.replace(/^\/+/, ''));
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'glos-postgres-tls-backup-'));

  function runBackup(hostname, caPath, label) {
    const targetUrl = new URL(sourceUrl);
    targetUrl.hostname = hostname;
    const outputDir = path.join(tempDir, label);
    const env = {
      ...process.env,
      DATABASE_URL: targetUrl.toString(),
      BACKUP_EXPECTED_DATABASE: databaseName,
      BACKUP_EXPECTED_HOST: hostname,
      BACKUP_SSLROOTCERT: caPath,
      BACKUP_DIR: outputDir,
    };
    fs.mkdirSync(outputDir, { recursive: true });
    const result = spawnSync(process.execPath, [backupScript], {
      cwd: projectRoot,
      env,
      encoding: 'utf8',
      timeout: 30000,
    });
    return { result, outputDir };
  }

  try {
    const trusted = runBackup(sourceUrl.hostname, trustedCa, 'trusted');
    assert.equal(
      trusted.result.status,
      0,
      'pg_dump must succeed when the PostgreSQL server certificate chains to the configured CA: ' +
        String(trusted.result.stderr || trusted.result.stdout || trusted.result.error || '')
    );
    const trustedArtifacts = fs.readdirSync(trusted.outputDir);
    assert.equal(trustedArtifacts.filter((name) => name.endsWith('.dump')).length, 1);
    assert.equal(trustedArtifacts.filter((name) => name.endsWith('.dump.sha256')).length, 1);

    const hostnameMismatch = runBackup('wrong.example.test', trustedCa, 'hostname-mismatch');
    assert.notEqual(
      hostnameMismatch.result.status,
      0,
      'verify-full must reject a trusted certificate whose SAN does not match the requested hostname'
    );
    assert.deepEqual(fs.readdirSync(hostnameMismatch.outputDir), [],
      'a failed TLS hostname check must not leave a partial dump or checksum');

    const untrusted = runBackup(sourceUrl.hostname, untrustedCa, 'untrusted-ca');
    assert.notEqual(
      untrusted.result.status,
      0,
      'verify-full must reject a server certificate signed by an untrusted CA'
    );
    assert.deepEqual(fs.readdirSync(untrusted.outputDir), [],
      'a failed CA validation must not leave a partial dump or checksum');
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});
