const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const crypto = require('node:crypto');
const { Pool } = require('pg');
const configureIsolatedTestDatabase = require('./test-database-guard');
const originalTestUrl = configureIsolatedTestDatabase();
const adminTestUrl = new URL(originalTestUrl);
adminTestUrl.pathname = '/glos_admin_bootstrap_test';
process.env.GLOS_TEST_DATABASE_URL = adminTestUrl.toString();
process.env.DATABASE_URL = adminTestUrl.toString();
const testDatabaseUrl = configureIsolatedTestDatabase();

async function resetAdminBootstrapDatabase() {
  const pool = new Pool({ connectionString: testDatabaseUrl });
  try {
    const tables = await pool.query(
      "SELECT tablename FROM pg_tables WHERE schemaname = 'public'"
    );
    if (tables.rows.length > 0) {
      const quoted = tables.rows.map((r) => '"' + r.tablename.replace(/"/g, '""') + '"').join(', ');
      await pool.query('TRUNCATE TABLE ' + quoted + ' RESTART IDENTITY CASCADE');
    }
  } finally {
    await pool.end();
  }
}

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

async function login(port, email, password) {
  return fetch(`http://127.0.0.1:${port}/api/login`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: 'https://glos-test.example',
    },
    body: JSON.stringify({ role: 'admin', email, password }),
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
  let concurrentApp;
  try {
    await resetAdminBootstrapDatabase();
    const concurrentPort = port + 1;
    app = startApp(baseEnv);
    concurrentApp = startApp({ ...baseEnv, PORT: String(concurrentPort) });
    await Promise.all([app.ready, concurrentApp.ready]);
    const combinedStartupLogs = app.getLogs().stdout + concurrentApp.getLogs().stdout;
    assert.match(combinedStartupLogs, /Utworzono początkowe konto administratora/);
    const bootstrapPool = new Pool({ connectionString: testDatabaseUrl });
    try {
      const admins = await bootstrapPool.query("SELECT COUNT(*)::int AS n FROM users WHERE role='admin'");
      assert.equal(admins.rows[0].n, 1, 'Dwa równoczesne starty muszą utworzyć dokładnie jedno konto administratora.');
    } finally {
      await bootstrapPool.end();
    }
    await stopApp(concurrentApp.child);
    concurrentApp = null;
    const firstLogin = await login(port, 'ADMIN@EXAMPLE.COM', 'Correct Horse Battery 2026!');
    const legacyCodeLogin = await loginWithLegacyCode(port, 'ADM-TEST-2026', '583104');
    assert.equal(legacyCodeLogin.status, 400, 'legacy administrator login code input must be rejected');
    assert.equal(firstLogin.status, 200, 'the configured e-mail and password should authenticate directly');
    const firstLoginPayload = await firstLogin.json();
    assert.equal(firstLoginPayload.user.role, 'admin');
    assert.equal(firstLoginPayload.mfaSetupRequired, undefined, 'first admin login must not require TOTP enrollment');
    assert.equal(firstLoginPayload.mfaRequired, undefined, 'admin login must not require a second-factor challenge');
    const sessionCookie = firstLogin.headers.get('set-cookie')?.split(';')[0];
    assert.ok(sessionCookie, 'direct admin login should create a session cookie');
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

    // Insert an active recovery token and queued mail job before rotation;
    // rotating administrator credentials must revoke both.
    const preRotationToken = 'pre-rotation-admin-token-' + crypto.randomBytes(16).toString('base64url');
    const preRotationTokenHash = crypto.createHash('sha256').update(preRotationToken).digest('hex');
    const seedPool = new Pool({ connectionString: testDatabaseUrl });
    try {
      const adminRow = await seedPool.query("SELECT id FROM users WHERE role='admin' LIMIT 1");
      const adminId = adminRow.rows[0].id;
      const future = Math.floor(Date.now() / 1000) + 1800;
      await seedPool.query(
        "INSERT INTO recovery_tokens(token_hash,user_id,purpose,expires_at) VALUES($1,$2,'pin_reset',$3)",
        [preRotationTokenHash, adminId, future]
      );
      await seedPool.query(
        "INSERT INTO recovery_mail_queue(user_id,recipient_email,base_url,purpose,token_ciphertext,token_iv,token_tag,available_at,expires_at) VALUES($1,'admin@example.com','https://glos-test.example','pin_reset','ct','iv','tag',$2,$3)",
        [adminId, future - 1800, future]
      );
    } finally {
      await seedPool.end();
    }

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
    const staleResetAttempt = await fetch(`http://127.0.0.1:${port}/api/recovery/reset-pin`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'https://glos-test.example' },
      body: JSON.stringify({ token: preRotationToken, credential: 'Attacker New Password 2026!' }),
    });
    assert.equal(staleResetAttempt.status, 400, 'recovery token issued before rotation must be revoked');
    const verifyPool = new Pool({ connectionString: testDatabaseUrl });
    try {
      const tokenRows = await verifyPool.query("SELECT COUNT(*)::int AS n FROM recovery_tokens WHERE token_hash=$1", [preRotationTokenHash]);
      assert.equal(tokenRows.rows[0].n, 0, 'rotation must delete pre-existing recovery tokens');
      const queueRows = await verifyPool.query("SELECT status, token_ciphertext FROM recovery_mail_queue WHERE recipient_email='admin@example.com'");
      assert.equal(queueRows.rows[0].status, 'failed', 'rotation must cancel pending recovery mail jobs');
      assert.equal(queueRows.rows[0].token_ciphertext, null, 'rotation must clear encrypted token payload');
    } finally {
      await verifyPool.end();
    }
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
    if (concurrentApp) await stopApp(concurrentApp.child);
    if (app) await stopApp(app.child);
    await resetAdminBootstrapDatabase();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
