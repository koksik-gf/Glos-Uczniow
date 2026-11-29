const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const configureIsolatedTestDatabase = require('./test-database-guard');
const { generateTotp } = require('../lib/admin-mfa');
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

let adminRecoveryCodes = [];

async function login(port, email, password) {
  const base = `http://127.0.0.1:${port}`;
  const headers = {
    'content-type': 'application/json',
    origin: 'https://glos-test.example',
  };
  const initial = await fetch(base + '/api/login', {
    method: 'POST',
    headers,
    body: JSON.stringify({ role: 'admin', email, password }),
  });
  const initialPayload = await initial.json();
  if (initial.status !== 200) return initial;

  assert.equal(initial.headers.get('set-cookie'), null,
    'Hasło administratora nie może samo tworzyć sesji przed drugim składnikiem.');

  if (initialPayload.mfaSetupRequired) {
    assert.ok(initialPayload.challengeToken);
    assert.match(initialPayload.totpSecret, /^[A-Z2-7]{32}$/);
    const confirmation = await fetch(base + '/api/login/mfa/setup/confirm', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        challengeToken: initialPayload.challengeToken,
        code: generateTotp(initialPayload.totpSecret),
      }),
    });
    const payload = await confirmation.json();
    if (confirmation.status === 200) {
      adminRecoveryCodes = payload.recoveryCodes || [];
      assert.equal(adminRecoveryCodes.length, 10, 'Pierwszy enrolment powinien wydać 10 jednorazowych kodów awaryjnych.');
    }
    return confirmation;
  }

  assert.equal(initialPayload.mfaRequired, true,
    'Po enrolmencie hasło administratora musi prowadzić do weryfikacji TOTP/kodu awaryjnego.');
  const recoveryCode = adminRecoveryCodes.shift();
  assert.ok(recoveryCode, 'Test musi zachować niewykorzystany kod awaryjny do kolejnego logowania.');
  return fetch(base + '/api/login/mfa', {
    method: 'POST',
    headers,
    body: JSON.stringify({ challengeToken: initialPayload.challengeToken, code: recoveryCode }),
  });
}
async function loginWithLegacyCode(port, code, pin) {
  return fetch(`http://127.0.0.1:${port}/api/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: 'https://glos-test.example' },
    body: JSON.stringify({ role: 'admin', code, pin }),
  });
}

test('Render admin bootstrap preserves existing credentials and applies one-time rotation exactly once', { timeout: 45000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'glos-admin-bootstrap-'));
  const dbPath = path.join(dir, 'glos.sqlite');
  const port = 22000 + Math.floor(Math.random() * 18000);
  const baseEnv = {
    NODE_ENV: 'production',
    APP_BASE_URL: 'https://glos-test.example',
    APP_SECRET: 'test-only-secret-'.padEnd(64, 'x'),
    DB_PATH: dbPath,
    PORT: String(port),
    BOOTSTRAP_ADMIN_PASSWORD: 'Correct Horse Battery 2026!',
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
    const firstLogin = await login(port, 'ADMIN@EXAMPLE.COM', 'Correct Horse Battery 2026!');
    const legacyCodeLogin = await loginWithLegacyCode(port, 'ADM-TEST-2026', '583104');
    assert.equal(legacyCodeLogin.status, 400, 'legacy administrator login code input must be rejected');
    assert.equal(firstLogin.status, 200, 'the configured e-mail and password followed by MFA should authenticate');
    const sessionCookie = firstLogin.headers.get('set-cookie')?.split(';')[0];
    assert.ok(sessionCookie, 'the admin session cookie must only appear after successful MFA enrollment/verification');
    const adminState = await fetch(`http://127.0.0.1:${port}/api/state`, {
      headers: { cookie: sessionCookie, origin: 'https://glos-test.example' },
    });
    assert.equal(adminState.status, 200, 'admin session must access the workspace without TOTP');
    await stopApp(app.child);
    app = null;

    const changedEnv = {
      ...baseEnv,
      BOOTSTRAP_ADMIN_PASSWORD: 'Another Correct Password 2026!',
    };
    app = startApp(changedEnv);
    await app.ready;
    const originalStillWorks = await login(port, 'admin@example.com', 'Correct Horse Battery 2026!');
    assert.equal(originalStillWorks.status, 200, 'restart must not reset an existing administrator');
    const newPinMustNotWork = await login(port, 'admin@example.com', 'Another Correct Password 2026!');
    assert.equal(newPinMustNotWork.status, 401, 'bootstrap variables must not replace an existing account');
    await stopApp(app.child);
    app = null;

    const rotatedEnv = {
      ...changedEnv,
      BOOTSTRAP_ADMIN_PASSWORD: 'Rotated Strong Password 2026!',
      BOOTSTRAP_ADMIN_EMAIL: 'rotated@example.com',
      ADMIN_CREDENTIALS_RESET_ID: 'reset-admin-credentials-v1',
    };
    app = startApp(rotatedEnv);
    await app.ready;
    const previousCredentials = await login(port, 'admin@example.com', 'Correct Horse Battery 2026!');
    assert.equal(previousCredentials.status, 401, 'previous credentials must stop working after rotation');
    const rotatedCredentials = await login(port, 'rotated@example.com', 'Rotated Strong Password 2026!');
    assert.equal(rotatedCredentials.status, 200, 'the configured email and rotated password must authenticate');
    await stopApp(app.child);
    app = null;

    const sameRotationDifferentEnv = {
      ...rotatedEnv,
      BOOTSTRAP_ADMIN_PASSWORD: 'Ignored New Password 2026!',
      BOOTSTRAP_ADMIN_EMAIL: 'other@example.com',
    };
    app = startApp(sameRotationDifferentEnv);
    await app.ready;
    const preservedCredentials = await login(port, 'rotated@example.com', 'Rotated Strong Password 2026!');
    assert.equal(preservedCredentials.status, 200, 'the same rotation ID must never repeat on restart');
    const ignoredCredentials = await login(port, 'other@example.com', 'Ignored New Password 2026!');
    assert.equal(ignoredCredentials.status, 401, 'changing bootstrap variables alone must not cause another rotation');
  } finally {
    if (app) await stopApp(app.child);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
