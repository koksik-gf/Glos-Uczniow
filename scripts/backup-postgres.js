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
  try {
    parsedUrl = new URL(databaseUrl);
  } catch {
    fail('DATABASE_URL nie jest prawidłowym adresem PostgreSQL.');
  }
  if (!['postgres:', 'postgresql:'].includes(parsedUrl.protocol)) {
    fail('DATABASE_URL musi wskazywać na PostgreSQL.');
  }

  const outputDir = path.resolve(
    process.env.BACKUP_DIR || path.join(os.homedir(), 'GlosUczniowBackups')
  );
  fs.mkdirSync(outputDir, { recursive: true, mode: 0o700 });

  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupPath = path.join(outputDir, 'glos-uczniow-' + timestamp + '.dump');
  const checksumPath = backupPath + '.sha256';

  const childEnv = { ...process.env, PGDATABASE: databaseUrl, PGSSLMODE: 'require' };
  delete childEnv.DATABASE_URL;
  delete childEnv.RESTORE_DATABASE_URL;
  delete childEnv.BACKUP_DIR;

  try {
    console.log('[backup:postgres] Rozpoczynam logiczny eksport. Adres bazy nie będzie wyświetlany.');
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
    fs.writeFileSync(checksumPath, digest + '  ' + path.basename(backupPath) + '\n', {
      encoding: 'utf8',
      mode: 0o600,
      flag: 'wx',
    });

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
    for (const file of [backupPath, checksumPath]) {
      try { fs.rmSync(file, { force: true }); } catch (_) {}
    }
    throw error;
  }
}

main().catch((error) => {
  console.error('[backup:postgres] BŁĄD: ' + (error && error.message ? error.message : 'Nieznany błąd.'));
  process.exitCode = 1;
});
