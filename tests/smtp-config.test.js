'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { normalizeSmtpPassword } = require('../lib/smtp-config');

test('SMTP app-password normalization removes copied whitespace', () => {
  assert.equal(normalizeSmtpPassword('abcd efgh ijkl mnop'), 'abcdefghijklmnop');
  assert.equal(normalizeSmtpPassword('  abcd\t efgh\n ijkl  '), 'abcdefghijkl');
  assert.equal(normalizeSmtpPassword(''), '');
});
