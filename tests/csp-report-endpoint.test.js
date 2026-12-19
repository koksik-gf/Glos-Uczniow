'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { app } = require('../server');

test('CSP endpoint accepts browser reports, logs only allow-listed metadata and rejects oversized bodies', async (t) => {
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => server.close(resolve)));

  const address = server.address();
  const url = `http://127.0.0.1:${address.port}`;
  const capturedLogs = [];
  const originalWarn = console.warn;
  console.warn = (...args) => capturedLogs.push(args.join(' '));

  t.after(() => { console.warn = originalWarn; });

  const report = {
    'csp-report': {
      'effective-directive': 'script-src-elem',
      disposition: 'report',
      'document-uri': 'https://glos.example/?reset=private-token',
      'blocked-uri': 'https://external.example/path?secret=value',
      'script-sample': 'private response text',
    },
  };
  const response = await fetch(url + '/api/security/csp-report', {
    method: 'POST',
    headers: { 'content-type': 'application/csp-report' },
    body: JSON.stringify(report),
  });

  assert.equal(response.status, 204);
  assert.match(response.headers.get('content-security-policy-report-only') || '', /report-uri\s+\/api\/security\/csp-report/i);
  assert.equal(capturedLogs.length, 1);
  assert.match(capturedLogs[0], /script-src-elem/);
  assert.equal(capturedLogs[0].includes('private-token'), false);
  assert.equal(capturedLogs[0].includes('external.example'), false);
  assert.equal(capturedLogs[0].includes('private response text'), false);

  const oversized = await fetch(url + '/api/security/csp-report', {
    method: 'POST',
    headers: { 'content-type': 'application/csp-report' },
    body: JSON.stringify({ 'csp-report': { 'effective-directive': 'script-src', sample: 'x'.repeat(20 * 1024) } }),
  });
  assert.equal(oversized.status, 400);

  const repeatedReport = () => fetch(url + '/api/security/csp-report', {
    method: 'POST',
    headers: { 'content-type': 'application/csp-report' },
    body: JSON.stringify({ 'csp-report': { 'effective-directive': 'img-src', disposition: 'report' } }),
  });
  // The initial valid report and the oversized request have already consumed
  // two slots. Fill the remaining 28 slots and verify that request 31 is rejected.
  for (let index = 0; index < 28; index++) {
    const accepted = await repeatedReport();
    assert.equal(accepted.status, 204, 'Reports within the per-minute limit should be accepted.');
  }
  const rateLimited = await repeatedReport();
  assert.equal(rateLimited.status, 429, 'The endpoint must reject reports above the per-minute limit.');
});
