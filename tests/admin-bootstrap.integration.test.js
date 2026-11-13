const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const configureIsolatedTestDatabase = require('./test-database-guard');
const testDatabaseUrl = configureIsolatedTestDatabase();

const root = path.join(__dirname, '..');

function startApp(env) {
  const child = spawn(process.execPath, ['server.js'], {
    cwd: root,
    env: { ...process.env, ...env, DATABASE_URL: testDatabaseUrl },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', chunk => { stdout += chunk.toString(); });
  child.stderr.on('data', chunk => { stderr += chunk.toString(); });

  const ready = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Server start timeout. stdout=${stdout} stderr=${stderr}`)), 15000);
    child.stdout.on('data', chunk => {
      if (stdout.includes('nasłuchuje na porcie')) {
        clearTimeout(timer);
        resolve();
      }
    });
    child.once('error', error => { clearTimeout(timer); reject(error); });
    child.once('exit', code => {
      if (!stdout.includes('nasłuchuje na porcie')) {
        clearTimeout(timer);
        reject(new Error(`Server exited early (${code}). stdout=${stdout} stderr=${stderr}`));
      }
    });
  });
  return { child, ready, getLogs: () => ({ stdout, stderr }) };
}

async function stopApp(child) {
  if (child.exitCode !== null) return;
  const closed = new Promise(resolve => child.once('exit', resolve));
  child.kill('SIGTERM');
  await Promise.race([closed, new Promise(resolve => setTimeout(resolve, 3000))]);
  if (child.exitCode === null) child.kill('SIGKILL');
}

async function login(port, code, pin) {
  return fetch(`http://127.0.0.1:${port}/api/login`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: `http://127.0.0.1:${port}`,
    },
    body: JSON.stringify({ role: 'admin', code, pin }),
  });
}

test('Render bootstrap creates an admin from BOOTSTRAP_ADMIN_PIN and does not overwrite an existing admin', { timeout: 30000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'glos-admin-bootstrap-'));
  const dbPath = path.join(dir, 'glos.sqlite');
  const port = 22000 + Math.floor(Math.random() * 18000);
  const baseEnv = {
    NODE_ENV: 'production',
    APP_SECRET: 'test-only-secret-'.padEnd(64, 'x'),
    DB_PATH: dbPath,
    PORT: String(port),
    BOOTSTRAP_ADMIN_CODE: 'ADM-TEST-2026',
    BOOTSTRAP_ADMIN_PIN: '583104',
    BOOTSTRAP_ADMIN_PIN_HASH: '',
    BOOTSTRAP_ADMIN_EMAIL: 'admin@example.com',
    BOOTSTRAP_ADMIN_NAME: 'Test Administrator',
    SMTP_HOST: '',
    SMTP_USER: '',
    SMTP_PASS: '',
    MAIL_FROM: '',
  };

  let app;
  try {
    app = startApp(baseEnv);
    await app.ready;
    assert.match(app.getLogs().stdout, /Utworzono początkowe konto administratora/);
    const firstLogin = await login(port, 'ADM-TEST-2026', '583104');
    assert.equal(firstLogin.status, 200, 'the configured code and PIN should authenticate');
    await stopApp(app.child);
    app = null;

    const changedEnv = {
      ...baseEnv,
      BOOTSTRAP_ADMIN_CODE: 'ADM-OTHER-2026',
      BOOTSTRAP_ADMIN_PIN: '619275',
    };
    app = startApp(changedEnv);
    await app.ready;
    const originalStillWorks = await login(port, 'ADM-TEST-2026', '583104');
    assert.equal(originalStillWorks.status, 200, 'restart must not reset an existing administrator');
    const newCredentialsMustNotWork = await login(port, 'ADM-OTHER-2026', '619275');
    assert.equal(newCredentialsMustNotWork.status, 401, 'bootstrap variables must not replace an existing account');
  } finally {
    if (app) await stopApp(app.child);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});


test('ADMIN_CREDENTIALS_RESET_ID rotates existing admin credentials exactly once', { timeout: 45000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'glos-admin-rotation-'));
  const dbPath = path.join(dir, 'glos.sqlite');
  const port = 22000 + Math.floor(Math.random() * 18000);
  const baseEnv = {
    NODE_ENV: 'production',
    APP_SECRET: 'test-only-secret-'.padEnd(64, 'x'),
    DB_PATH: dbPath,
    PORT: String(port),
    BOOTSTRAP_ADMIN_CODE: 'ADM-INITIAL-2026',
    BOOTSTRAP_ADMIN_PIN: '583104',
    BOOTSTRAP_ADMIN_PIN_HASH: '',
    BOOTSTRAP_ADMIN_EMAIL: 'admin@example.com',
    BOOTSTRAP_ADMIN_NAME: 'Test Administrator',
    SMTP_HOST: '',
    SMTP_USER: '',
    SMTP_PASS: '',
    MAIL_FROM: '',
  };

  let app;
  try {
    app = startApp(baseEnv);
    await app.ready;
    const original = await login(port, 'ADM-INITIAL-2026', '583104');
    assert.equal(original.status, 200);
    await stopApp(app.child);
    app = null;

    const rotatedEnv = {
      ...baseEnv,
      BOOTSTRAP_ADMIN_CODE: 'ADM-ROTATED-2026',
      BOOTSTRAP_ADMIN_PIN: '619275',
      BOOTSTRAP_ADMIN_EMAIL: 'new-admin@example.com',
      ADMIN_CREDENTIALS_RESET_ID: 'reset-admin-credentials-v1',
    };
    app = startApp(rotatedEnv);
    await app.ready;
    const oldCredentials = await login(port, 'ADM-INITIAL-2026', '583104');
    assert.equal(oldCredentials.status, 401, 'previous credentials must stop working after rotation');
    const newCredentials = await login(port, 'ADM-ROTATED-2026', '619275');
    assert.equal(newCredentials.status, 200, 'the requested credentials must authenticate after rotation');
    await stopApp(app.child);
    app = null;

    const sameRotationDifferentEnv = {
      ...rotatedEnv,
      BOOTSTRAP_ADMIN_CODE: 'ADM-MUST-NOT-APPLY',
      BOOTSTRAP_ADMIN_PIN: '714286',
      BOOTSTRAP_ADMIN_EMAIL: 'other@example.com',
    };
    app = startApp(sameRotationDifferentEnv);
    await app.ready;
    const preservedCredentials = await login(port, 'ADM-ROTATED-2026', '619275');
    assert.equal(preservedCredentials.status, 200, 'the same rotation ID must never repeat on restart');
    const ignoredCredentials = await login(port, 'ADM-MUST-NOT-APPLY', '714286');
    assert.equal(ignoredCredentials.status, 401, 'changing bootstrap variables alone must not cause another rotation');
  } finally {
    if (app) await stopApp(app.child);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
