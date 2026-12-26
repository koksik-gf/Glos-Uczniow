'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const EXPECTED_TABLES = [
  'users',
  'sessions',
  'recovery_tokens',
  'recovery_mail_events',
  'recovery_mail_queue',
  'admin_mfa',
  'admin_mfa_recovery_codes',
  'admin_mfa_challenges',
  'surveys',
  'survey_vote_marks',
  'survey_votes',
  'events',
  'event_registrations',
  'event_feedback',
  'feedback_forms',
  'feedback_submission_marks',
  'feedback_responses',
  'ideas',
  'idea_supports',
  'impacts',
  'points_log',
  'audit_log',
];

const PREFLIGHT_SQL = [
  'SELECT (',
  '  (SELECT COUNT(*) FROM pg_namespace n',
  "   WHERE n.nspname NOT IN ('pg_catalog', 'information_schema', 'pg_toast', 'public')",
  "     AND n.nspname NOT LIKE 'pg!_temp!_%' ESCAPE '!'",
  "     AND n.nspname NOT LIKE 'pg_toast!_temp!_%' ESCAPE '!'",
  "     AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_namespace'::regclass AND d.objid = n.oid AND d.deptype = 'e'))",
  '  + (SELECT COUNT(*) FROM pg_class c',
  '   JOIN pg_namespace n ON n.oid = c.relnamespace',
  "   WHERE n.nspname NOT IN ('pg_catalog', 'information_schema', 'pg_toast')",
  "     AND n.nspname NOT LIKE 'pg!_temp!_%' ESCAPE '!'",
  "     AND n.nspname NOT LIKE 'pg_toast!_temp!_%' ESCAPE '!'",
  "     AND c.relkind IN ('r', 'p', 'v', 'm', 'f', 'S')",
  "     AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_class'::regclass AND d.objid = c.oid AND d.deptype = 'e'))",
  '  + (SELECT COUNT(*) FROM pg_proc p',
  '     JOIN pg_namespace n ON n.oid = p.pronamespace',
  "     WHERE n.nspname NOT IN ('pg_catalog', 'information_schema', 'pg_toast')",
  "       AND n.nspname NOT LIKE 'pg!_temp!_%' ESCAPE '!'",
  "       AND n.nspname NOT LIKE 'pg_toast!_temp!_%' ESCAPE '!'",
  "       AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e'))",
  '  + (SELECT COUNT(*) FROM pg_type t',
  '     JOIN pg_namespace n ON n.oid = t.typnamespace',
  "     WHERE n.nspname NOT IN ('pg_catalog', 'information_schema', 'pg_toast')",
  "       AND n.nspname NOT LIKE 'pg!_temp!_%' ESCAPE '!'",
  "       AND n.nspname NOT LIKE 'pg_toast!_temp!_%' ESCAPE '!'",
  "       AND t.typtype IN ('c', 'd', 'e', 'r', 'm')",
  "       AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_type'::regclass AND d.objid = t.oid AND d.deptype = 'e'))",
  ') AS total;',
].join('\n');

function fail(message) {
  throw new Error(message);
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
  // Reject libpq query overrides so preflight and restore cannot resolve different targets.
  if (target.search || target.hash) {
    fail('ODMOWA: RESTORE_DATABASE_URL nie może zawierać parametrów ani fragmentu.');
  }

  const hostname = target.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const localHosts = new Set(['localhost', '127.0.0.1', '::1']);
  if (!localHosts.has(hostname)) {
    fail('ODMOWA: odtwarzanie testowe jest dozwolone wyłącznie na localhost / 127.0.0.1 / ::1.');
  }

  let databaseName;
  try {
    databaseName = decodeURIComponent(target.pathname.replace(/^\/+/, ''));
  } catch {
    fail('ODMOWA: nazwa lokalnej bazy docelowej jest nieprawidłowa.');
  }
  if (!/^[A-Za-z0-9_][A-Za-z0-9_-]{0,62}$/.test(databaseName)) {
    fail('ODMOWA: nazwa lokalnej bazy docelowej musi być prostym identyfikatorem PostgreSQL.');
  }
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

  // Do not let inherited libpq settings redirect the restore or leak a caller's
  // PGPASSWORD into a target URL that intentionally contains no password.
  const restoreEnv = { ...process.env };
  for (const key of Object.keys(restoreEnv)) {
    if (key.startsWith('PG')) delete restoreEnv[key];
  }
  Object.assign(restoreEnv, {
    PGHOST: hostname,
    PGPORT: target.port || '5432',
    PGUSER: decodeURIComponent(target.username),
    PGDATABASE: databaseName,
    PGSSLMODE: 'disable',
  });
  if (target.password) {
    restoreEnv.PGPASSWORD = decodeURIComponent(target.password);
  }
  delete restoreEnv.RESTORE_DATABASE_URL;
  delete restoreEnv.DATABASE_URL;

  const preflight = run('psql', [
    '--no-psqlrc',
    '--set=ON_ERROR_STOP=1',
    '--tuples-only',
    '--no-align',
    '--command',
    PREFLIGHT_SQL,
  ], restoreEnv, true);

  const existingObjects = Number(String(preflight.stdout || '').trim());
  if (!Number.isInteger(existingObjects) || existingObjects !== 0) {
    fail('ODMOWA: lokalna baza testowa nie jest pusta (wykryto istniejące obiekty w schematach użytkownika). Skrypt niczego w niej nie usuwa.');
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

if (require.main === module) {
  main().catch((error) => {
    console.error('[verify:postgres-backup] BŁĄD: ' + (error && error.message ? error.message : 'Nieznany błąd.'));
    process.exitCode = 1;
  });
}

module.exports = { PREFLIGHT_SQL, EXPECTED_TABLES };
