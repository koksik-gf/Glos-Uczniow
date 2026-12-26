'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');

test('previewStudent filters archived records across all collections and exitStudentPreview restores them', () => {
  const html = fs.readFileSync(path.join(root, 'public', 'index.html'), 'utf8');
  assert.match(html, /_previewBackup=\{role:state\.role,page:state\.page,surveys:state\.surveys,events:state\.events,feedbackForms:state\.feedbackForms,ideas:state\.ideas,impact:state\.impact/);
  assert.match(html, /state\.surveys=state\.surveys\.filter\(s=>!s\.archived&&s\.status==='Aktywna'\)/);
  assert.match(html, /state\.events=state\.events\.filter\(e=>!e\.archived&&e\.status==='Otwarte'\)/);
  assert.match(html, /state\.feedbackForms=state\.feedbackForms\.filter\(f=>!f\.archived&&f\.status==='Aktywna'\)/);
  assert.match(html, /state\.ideas=state\.ideas\.filter\(i=>!i\.archived\)/);
  assert.match(html, /state\.impact=state\.impact\.filter\(i=>!i\.archived\)/);
  assert.match(html, /state\.ideas=_previewBackup\.ideas;state\.impact=_previewBackup\.impact;/);
});

test('start-page reward copy clarifies anonymous participation does not earn individual points', () => {
  const html = fs.readFileSync(path.join(root, 'public', 'index.html'), 'utf8');
  assert.match(html, /Ankiety \+1 \(zwykłe\).*Zwrotne \+2 \(zwykłe\)/);
  assert.match(html, /\+1 pkt za udział \(nieanonimowe\)/);
  assert.match(html, /\+2 pkt za udział \(nieanonimowe\)/);
});

test('administrator CLI scripts enforce 254-char email limit and case-insensitive uniqueness', () => {
  for (const rel of ['scripts/set-admin-credentials.js', 'scripts/setup-admin.js', 'set-admin-email.js']) {
    const src = fs.readFileSync(path.join(root, rel), 'utf8');
    assert.match(src, /s\.length <= 254/, `${rel} must enforce 254-character email limit`);
  }
  for (const rel of ['scripts/set-admin-credentials.js', 'set-admin-email.js']) {
    const src = fs.readFileSync(path.join(root, rel), 'utf8');
    assert.match(src, /lower\(email\)=lower\(\?\) AND id!=\?/, `${rel} must reject email assigned to another administrator`);
  }
});

test('restore runbook binds local Docker restore port to loopback 127.0.0.1', () => {
  const runbook = fs.readFileSync(path.join(root, 'docs', 'POSTGRES_BACKUP_RUNBOOK.md'), 'utf8');
  assert.match(runbook, /-p 127\.0\.0\.1:5433:5432/);
  assert.doesNotMatch(runbook, /-p 5433:5432/);
  assert.match(runbook, /BACKUP_EXPECTED_DATABASE/);
  assert.match(runbook, /BACKUP_EXPECTED_HOST/);
  assert.match(runbook, /BACKUP_SSLROOTCERT/);
});
