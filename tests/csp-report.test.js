'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeCspReports } = require('../lib/csp-report');

test('legacy CSP report is reduced to safe diagnostic metadata', () => {
  const result = normalizeCspReports({
    'csp-report': {
      'effective-directive': 'script-src-elem',
      'violated-directive': "script-src 'unsafe-inline'",
      disposition: 'report',
      'status-code': 200,
      'document-uri': 'https://glos.example/?reset=private-token',
      'blocked-uri': 'https://external.example/path?secret=value',
      'original-policy': "default-src 'self'; script-src 'unsafe-inline'",
      'script-sample': 'user supplied content',
    },
  });

  assert.deepEqual(result, [{
    directive: 'script-src-elem',
    disposition: 'report',
    statusCode: 200,
  }]);
  assert.equal(JSON.stringify(result).includes('private-token'), false);
  assert.equal(JSON.stringify(result).includes('user supplied content'), false);
});

test('Reporting API records are normalized and limited per request', () => {
  const reports = Array.from({ length: 8 }, (_, index) => ({
    type: 'csp-violation',
    url: 'https://glos.example/path?token=must-not-be-logged',
    body: {
      effectiveDirective: index % 2 ? 'style-src-attr' : 'script-src-elem',
      disposition: 'report',
      statusCode: 200,
      blockedURL: 'https://third-party.example/resource',
    },
  }));

  const result = normalizeCspReports(reports);
  assert.equal(result.length, 5);
  assert.equal(result[0].directive, 'script-src-elem');
  assert.equal(result[1].directive, 'style-src-attr');
  assert.equal(JSON.stringify(result).includes('third-party.example'), false);
  assert.equal(JSON.stringify(result).includes('must-not-be-logged'), false);
});

test('invalid directives and non-report payloads are ignored safely', () => {
  assert.deepEqual(normalizeCspReports(null), []);
  assert.deepEqual(normalizeCspReports({ 'csp-report': null }), []);
  assert.deepEqual(normalizeCspReports({
    'csp-report': { 'effective-directive': "script-src; console.log('x')" },
  }), []);
  assert.deepEqual(normalizeCspReports([
    { type: 'network-error', body: { effectiveDirective: 'script-src' } },
    { type: 'csp-violation', body: { effectiveDirective: 'bad directive value' } },
  ]), []);
});

test('only allow-listed fields can leave the report normalizer', () => {
  const result = normalizeCspReports({
    effectiveDirective: 'img-src',
    disposition: 'unexpected',
    statusCode: 999,
    documentURL: 'https://glos.example/private',
    sample: 'should not be copied',
  });
  assert.deepEqual(result, [{ directive: 'img-src' }]);
  assert.deepEqual(Object.keys(result[0]), ['directive']);
});
