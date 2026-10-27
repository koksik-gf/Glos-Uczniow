const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const packageJson = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const server = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
const dbSource = fs.readFileSync(path.join(root, 'db.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'public', 'index.html'), 'utf8');

test('private event feedback text is not selected for the shared event workspace', () => {
  assert.ok(server.includes("SELECT COUNT(*) AS count, AVG(rating) AS avg FROM event_feedback WHERE event_id=?"));
  assert.ok(!server.includes('MAX(note) AS note'));
  assert.match(server, /Prywatne komentarze nie trafiają do danych wydarzenia/);
});

test('event creation validates canonical date and time server-side', () => {
  assert.ok(server.includes('const validDate ='));
  assert.ok(server.includes('const validTime ='));
  assert.ok(server.includes('Podaj nazwę, prawidłową datę i godzinę oraz miejsce wydarzenia'));
});

test('workspace sorts events by event date and time, not creation date', () => {
  assert.match(server, /ORDER BY CASE WHEN date >= date\('now'\) THEN 0 ELSE 1 END, date ASC, time ASC/);
});

test('CSP is configured in report-only mode until inline scripts are removed', () => {
  assert.match(server, /contentSecurityPolicy:\s*\{\s*reportOnly:\s*true/);
  assert.ok(html.includes('onclick=') || html.includes('onsubmit='));
});

test('event form uses browser-native date and time fields', () => {
  assert.match(html, /id="ed" type="date"/);
  assert.match(html, /id="eh" type="time"/);
});

test('anonymous vote routes keep response association separate from eligibility markers', () => {
  assert.match(dbSource, /CREATE TABLE IF NOT EXISTS survey_vote_marks/);
  assert.match(dbSource, /CREATE TABLE IF NOT EXISTS survey_votes/);
  assert.match(server, /survey\.anonymous\?null:req\.user\.id/);
});

// Keep a static invariant on the key endpoint authorization boundaries.
test('state endpoint requires an authenticated session and role-specific endpoints enforce admin', () => {
  assert.match(server, /app\.get\('\/api\/state', auth/);
  assert.match(server, /app\.post\('\/api\/admin\/events', auth, role\('admin'\)/);
  assert.match(server, /app\.post\('\/api\/student\/vote', auth, role\('student'\)/);
});

test('package exposes the test suite and the missing local env template is documented', () => {
  assert.equal(packageJson.scripts['test:api'], 'node --test tests/api.test.js');
  assert.equal(packageJson.scripts.test, 'npm run check && npm run test:api');
  assert.ok(fs.existsSync(path.join(root, '.env.example')));
  assert.ok(fs.existsSync(path.join(root, '.github', 'workflows', 'test.yml')));
});

test('initial admin can be provisioned from Render PIN secret without manually generating a bcrypt hash', () => {
  assert.match(server, /process\.env\.BOOTSTRAP_ADMIN_PIN\s*\|\|\s*''/);
  assert.match(server, /if \(!\^\\d\{6,12\}\$\/.test\(configuredPin\)\)/);
  assert.match(server, /pinHash = bcrypt\.hashSync\(configuredPin, 12\)/);
  assert.match(server, /if \(count > 0\) return true/);
  assert.match(server, /A PIN is hashed only when the database has no administrator/);
});
