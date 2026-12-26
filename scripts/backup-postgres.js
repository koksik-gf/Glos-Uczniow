'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

// Backups may contain student and administrator records. Restrict newly created
// files before pg_dump starts writing, not only after the export completes.
process.umask(0o077);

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
  const databaseUrl = String(process.env.DATABASE_URL || '').trim();
  if (!databaseUrl) {
    fail('Brak DATABASE_URL. Ustaw External Database URL z Render tylko lokalnie; nie zapisuj go w repozytorium.');
  }

  let parsedUrl;
  let connection;
  try {
    parsedUrl = new URL(databaseUrl);
    connection = {
      host: parsedUrl.hostname,
      port: parsedUrl.port || '5432',
      user: decodeURIComponent(parsedUrl.username),
      password: decodeURIComponent(parsedUrl.password),
      database: decodeURIComponent(parsedUrl.pathname.replace(/^\/+/, '')),
    };
  } catch {
    fail('DATABASE_URL nie jest prawidłowym adresem PostgreSQL.');
  }

  if (!['postgres:', 'postgresql:'].includes(parsedUrl.protocol)) {
    fail('DATABASE_URL musi wskazywać na PostgreSQL.');
  }
  if (!connection.host || !connection.user || !connection.password || !connection.database) {
    fail('DATABASE_URL nie zawiera kompletnych danych połączenia PostgreSQL.');
  }
  const expectedDatabase = String(process.env.BACKUP_EXPECTED_DATABASE || '').trim();
  if (!expectedDatabase || connection.database !== expectedDatabase) {
    fail('Odmowa: BACKUP_EXPECTED_DATABASE musi dokładnie potwierdzać nazwę źródłowej bazy.');
  }

  const expectedHost = String(process.env.BACKUP_EXPECTED_HOST || '').trim().toLowerCase();
  if (!expectedHost || connection.host.toLowerCase() !== expectedHost) {
    fail('Odmowa: BACKUP_EXPECTED_HOST musi dokładnie potwierdzać host źródłowej bazy.');
  }
  if (['localhost', '127.0.0.1', '::1'].includes(connection.host.toLowerCase())) {
    fail('Eksport wymaga zewnętrznego adresu bazy. Sprawdź, czy używasz External Database URL z Render.');
  }

  const outputDir = path.resolve(
    process.env.BACKUP_DIR || path.join(os.homedir(), 'GlosUczniowBackups')
  );
  fs.mkdirSync(outputDir, { recursive: true, mode: 0o700 });

  const sslRootCertRaw = String(process.env.BACKUP_SSLROOTCERT || process.env.PGSSLROOTCERT || '').trim();
  if (!sslRootCertRaw) {
    fail('Odmowa: brak zaufanego certyfikatu CA (ustaw BACKUP_SSLROOTCERT lub PGSSLROOTCERT). Połączenie backupu wymaga PGSSLMODE=verify-full.');
  }
  const sslRootCertPath = path.resolve(sslRootCertRaw);
  let sslRootCertStat;
  try {
    sslRootCertStat = fs.statSync(sslRootCertPath);
  } catch {
    fail('Odmowa: plik certyfikatu CA (BACKUP_SSLROOTCERT / PGSSLROOTCERT) nie istnieje lub jest niedostępny.');
  }
  if (!sslRootCertStat.isFile()) {
    fail('Odmowa: BACKUP_SSLROOTCERT / PGSSLROOTCERT musi wskazywać na plik certyfikatu CA.');
  }

  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const uniqueSuffix = process.pid + '-' + crypto.randomBytes(8).toString('hex');
  const backupPath = path.join(outputDir, 'glos-uczniow-' + timestamp + '-' + uniqueSuffix + '.dump');
  const checksumPath = backupPath + '.sha256';
  let backupOwned = false;
  let checksumOwned = false;

  // libpq expects separate PG* variables. PGDATABASE must contain only the
  // database name, not the full connection URL; otherwise pg_dump falls back
  // to localhost and tries the default port.
  const childEnv = { ...process.env };
  // Do not inherit libpq settings from the caller: PGHOSTADDR, PGSERVICE,
  // PGOPTIONS or other PG* values could redirect or alter the backup session.
  for (const key of Object.keys(childEnv)) {
    if (key.startsWith('PG')) delete childEnv[key];
  }
  Object.assign(childEnv, {
    PGHOST: connection.host,
    PGPORT: connection.port,
    PGUSER: connection.user,
    PGPASSWORD: connection.password,
    PGDATABASE: connection.database,
    PGSSLMODE: 'verify-full',
    PGSSLROOTCERT: sslRootCertPath,
  });
  delete childEnv.DATABASE_URL;
  delete childEnv.RESTORE_DATABASE_URL;
  delete childEnv.BACKUP_DIR;
  delete childEnv.BACKUP_SSLROOTCERT;

  try {
    console.log('[backup:postgres] Rozpoczynam logiczny eksport. Adres bazy nie będzie wyświetlany.');
    backupOwned = true;
    run('pg_dump', [
      '--format=custom',
      '--no-owner',
      '--no-acl',
      '--no-password',
      '--file',
      backupPath,
    ], childEnv);

    const stat = fs.statSync(backupPath);
    if (!stat.isFile() || stat.size < 1) {
      fail('Eksport nie utworzył prawidłowego pliku.');
    }

    const archiveList = run('pg_restore', ['--list', backupPath], childEnv, true);
    if (!String(archiveList.stdout || '').trim()) {
      fail('Archiwum nie zawiera listy obiektów PostgreSQL.');
    }

    const digest = await sha256File(backupPath);
    // Acquire the sidecar exclusively before recording ownership. If writing fails
    // after creation, cleanup can still remove only this invocation's partial file.
    const checksumFd = fs.openSync(checksumPath, 'wx', 0o600);
    checksumOwned = true;
    try {
      fs.writeFileSync(checksumFd, digest + '  ' + path.basename(backupPath) + '\n', 'utf8');
    } finally {
      fs.closeSync(checksumFd);
    }

    try {
      fs.chmodSync(backupPath, 0o600);
      fs.chmodSync(checksumPath, 0o600);
    } catch (error) {
      if (process.platform !== 'win32') throw error;
    }

    console.log('[backup:postgres] Eksport i kontrola archiwum zakończone.');
    console.log('[backup:postgres] Plik: ' + backupPath);
    console.log('[backup:postgres] Rozmiar: ' + stat.size + ' B');
    console.log('[backup:postgres] SHA-256: ' + digest);
    console.log('[backup:postgres] Wykonaj osobny test odtworzenia: npm run verify:postgres-backup -- <plik.dump>.');
  } catch (error) {
    const ownedFiles = [];
    if (backupOwned) ownedFiles.push(backupPath);
    if (checksumOwned) ownedFiles.push(checksumPath);
    for (const file of ownedFiles) {
      try { fs.rmSync(file, { force: true }); } catch (_) {}
    }
    throw error;
  }
}

main().catch((error) => {
  console.error('[backup:postgres] BŁĄD: ' + (error && error.message ? error.message : 'Nieznany błąd.'));
  process.exitCode = 1;
});
