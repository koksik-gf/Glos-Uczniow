'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const EXPECTED_TABLES = [
  'admin_mfa',
  'admin_mfa_challenges',
  'admin_mfa_recovery_codes',
  'audit_log',
  'council_memberships',
  'event_feedback',
  'event_registrations',
  'events',
  'feedback_forms',
  'feedback_responses',
  'feedback_submission_marks',
  'idea_supports',
  'ideas',
  'impacts',
  'pin_recovery_credentials',
  'pin_recovery_mail_queue',
  'pin_recovery_requests',
  'points_log',
  'recovery_mail_events',
  'recovery_mail_queue',
  'recovery_tokens',
  'sessions',
  'survey_vote_marks',
  'survey_votes',
  'surveys',
  'users',
];

function fail(message) {
  throw new Error(message);
}

function safeClientEnvironment() {
  const allowed = [
    'PATH', 'Path', 'PATHEXT', 'SystemRoot', 'SYSTEMROOT', 'WINDIR', 'COMSPEC',
    'TEMP', 'TMP', 'HOME', 'USERPROFILE', 'HOMEDRIVE', 'HOMEPATH',
    'APPDATA', 'LOCALAPPDATA', 'LANG', 'LC_ALL', 'TZ',
    'SSL_CERT_FILE', 'SSL_CERT_DIR', 'PGSSLROOTCERT', 'LD_LIBRARY_PATH', 'DYLD_LIBRARY_PATH',
  ];
  const env = {};
  for (const key of allowed) {
    if (typeof process.env[key] === 'string') env[key] = process.env[key];
  }
  return env;
}

function run(command, args, env, captureStdout = false) {
  const result = spawnSync(command, args, {
    env,
    encoding: 'utf8',
    stdio: captureStdout ? ['ignore', 'pipe', 'inherit'] : 'inherit',
  });

  if (result.error) {
    if (result.error.code === 'ENOENT') {
      fail('Nie znaleziono narzędzia ' + command + '. Zainstaluj PostgreSQL Client Tools i sprawdź PATH.');
    }
    throw result.error;
  }

  if (result.status !== 0) {
    fail(command + ' zakończył się niepowodzeniem (kod: ' + result.status + ').');
  }

  return result;
}

function sha256File(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

async function main() {
  const backupPath = path.resolve(process.argv[2] || '');
  if (!process.argv[2] || !fs.existsSync(backupPath) || !fs.statSync(backupPath).isFile()) {
    fail('Podaj istniejący plik kopii: npm run verify:postgres-backup -- <plik.dump>.');
  }

  const restoreUrl = String(process.env.RESTORE_DATABASE_URL || '').trim();
  if (!restoreUrl) {
    fail('Ustaw RESTORE_DATABASE_URL dla lokalnej, pustej bazy testowej.');
  }

  let target;
  try {
    target = new URL(restoreUrl);
  } catch {
    fail('RESTORE_DATABASE_URL nie jest prawidłowym adresem PostgreSQL.');
  }

  if (!['postgres:', 'postgresql:'].includes(target.protocol)) {
    fail('RESTORE_DATABASE_URL musi wskazywać na PostgreSQL.');
  }

  const hostname = target.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const localHosts = new Set(['localhost', '127.0.0.1', '::1']);
  if (!localHosts.has(hostname)) {
    fail('ODMOWA: odtwarzanie testowe jest dozwolone wyłącznie na localhost / 127.0.0.1 / ::1.');
  }

  const databaseName = decodeURIComponent(target.pathname.replace(/^\/+/, ''));
  if (!/test/i.test(databaseName)) {
    fail('ODMOWA: nazwa lokalnej bazy docelowej musi zawierać słowo „test”.');
  }

  const checksumPath = backupPath + '.sha256';
  if (!fs.existsSync(checksumPath)) {
    fail('Brak pliku sumy kontrolnej .sha256 obok kopii.');
  }

  const checksumLine = fs.readFileSync(checksumPath, 'utf8').trim();
  const checksumMatch = /^([a-f0-9]{64})\s+/i.exec(checksumLine);
  if (!checksumMatch) {
    fail('Plik sumy kontrolnej ma nieprawidłowy format.');
  }

  const actualDigest = await sha256File(backupPath);
  if (actualDigest.toLowerCase() !== checksumMatch[1].toLowerCase()) {
    fail('Suma SHA-256 nie zgadza się. Nie odtwarzam zmienionego pliku.');
  }

  const restoreEnv = {
    ...safeClientEnvironment(),
    PGHOST: hostname,
    PGPORT: target.port || '5432',
    PGUSER: decodeURIComponent(target.username),
    PGDATABASE: databaseName,
    PGSSLMODE: 'disable',
  };
  if (target.password) {
    restoreEnv.PGPASSWORD = decodeURIComponent(target.password);
  }
  delete restoreEnv.RESTORE_DATABASE_URL;
  delete restoreEnv.DATABASE_URL;

  const preflight = run('psql', [
    '--no-psqlrc',
    '--no-password',
    '--set=ON_ERROR_STOP=1',
    '--tuples-only',
    '--no-align',
    '--command',
    "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE';",
  ], restoreEnv, true);

  const existingTables = Number(String(preflight.stdout || '').trim());
  if (!Number.isInteger(existingTables) || existingTables !== 0) {
    fail('ODMOWA: lokalna baza testowa nie jest pusta. Skrypt niczego w niej nie usuwa.');
  }

  console.log('[verify:postgres-backup] Suma SHA-256 poprawna.');
  console.log('[verify:postgres-backup] Odtwarzam kopię wyłącznie do pustej lokalnej bazy testowej.');

  run('pg_restore', [
    '--single-transaction',
    '--exit-on-error',
    '--no-owner',
    '--no-acl',
    '--no-password',
    '--dbname',
    databaseName,
    backupPath,
  ], restoreEnv);

  const tableNames = EXPECTED_TABLES.map((name) => "'" + name + "'").join(', ');
  const sql = [
    'SELECT',
    "  (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' AND table_name IN (" + tableNames + "))::text || '|' ||",
    "  (SELECT COUNT(*) FROM users WHERE role = 'admin')::text || '|' ||",
    "  (SELECT COUNT(*) FROM users WHERE role = 'student')::text;",
  ].join('\n');

  const result = run('psql', [
    '--no-psqlrc',
    '--no-password',
    '--set=ON_ERROR_STOP=1',
    '--tuples-only',
    '--no-align',
    '--command',
    sql,
  ], restoreEnv, true);

  const row = String(result.stdout || '').trim().split(/\r?\n/).filter(Boolean).pop() || '';
  const values = row.split('|').map((value) => Number(value));
  if (values.length !== 3 || !values.every(Number.isInteger)) {
    fail('Nie udało się odczytać kontrolnych liczników odtworzonej bazy.');
  }

  const [tableCount, adminCount, studentCount] = values;
  if (tableCount !== EXPECTED_TABLES.length) {
    fail('Odtworzenie nie zawiera pełnego schematu (' + tableCount + '/' + EXPECTED_TABLES.length + ' tabel).');
  }

  console.log('[verify:postgres-backup] ODTWORZENIE ZALICZONE.');
  console.log('[verify:postgres-backup] Tabele schematu: ' + tableCount + '/' + EXPECTED_TABLES.length);
  console.log('[verify:postgres-backup] Konta administratora: ' + adminCount);
  console.log('[verify:postgres-backup] Konta uczniów: ' + studentCount);
  console.log('[verify:postgres-backup] Nie wypisano danych osobowych ani danych logowania.');
  console.log('[verify:postgres-backup] Skrypt nie używa DROP ani --clean.');
}

main().catch((error) => {
  console.error('[verify:postgres-backup] BŁĄD: ' + (error && error.message ? error.message : 'Nieznany błąd.'));
  process.exitCode = 1;
});
