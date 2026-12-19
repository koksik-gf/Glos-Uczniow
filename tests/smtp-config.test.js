'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { normalizeSmtpPassword, resolveSmtpSecure, buildSmtpTransportOptions, classifySmtpError, isSmtpConfigurationFailure, maskEmail } = require('../lib/smtp-config');

test('SMTP app-password normalization removes copied whitespace', () => {
  assert.equal(normalizeSmtpPassword('abcd efgh ijkl mnop'), 'abcdefghijklmnop');
  assert.equal(normalizeSmtpPassword('  abcd\t efgh\n ijkl  '), 'abcdefghijkl');
  assert.equal(normalizeSmtpPassword(''), '');
});

test('SMTP secure flag: explicit value wins, otherwise port 465 implies implicit TLS', () => {
  assert.equal(resolveSmtpSecure({ SMTP_PORT: '465' }), true);
  assert.equal(resolveSmtpSecure({ SMTP_PORT: '587' }), false);
  assert.equal(resolveSmtpSecure({ SMTP_PORT: '465', SMTP_SECURE: 'false' }), false);
  assert.equal(resolveSmtpSecure({ SMTP_PORT: '587', SMTP_SECURE: 'TRUE' }), true);
});

test('Gmail transport options use trimmed user and whitespace-free app password', () => {
  const opts = buildSmtpTransportOptions({ SMTP_HOST: ' smtp.gmail.com ', SMTP_PORT: '465', SMTP_SECURE: 'true', SMTP_USER: ' sender@gmail.com ', SMTP_PASS: 'abcd efgh ijkl mnop' });
  assert.equal(opts.host, 'smtp.gmail.com');
  assert.equal(opts.port, 465);
  assert.equal(opts.secure, true);
  assert.deepEqual(opts.auth, { user: 'sender@gmail.com', pass: 'abcdefghijklmnop' });
});

test('Gmail 535-5.7.8 is classified as auth failure, not as recipient failure', () => {
  const err = Object.assign(new Error('Invalid login: 535-5.7.8 Username and Password not accepted.'), { code: 'EAUTH', responseCode: 535 });
  assert.equal(classifySmtpError(err), 'SMTP_AUTH_FAILED');
  assert.equal(isSmtpConfigurationFailure('SMTP_AUTH_FAILED'), true);
  assert.equal(classifySmtpError(Object.assign(new Error('Can\'t send mail - all recipients were rejected'), { code: 'EENVELOPE', responseCode: 550 })), 'SMTP_RECIPIENT_REJECTED');
  assert.equal(isSmtpConfigurationFailure('SMTP_RECIPIENT_REJECTED'), false);
  assert.equal(classifySmtpError(Object.assign(new Error('Greeting never received'), { code: 'ETIMEDOUT' })), 'SMTP_CONNECTION_FAILED');
  assert.equal(classifySmtpError(new Error('SMTP_RECIPIENT_NOT_ACCEPTED')), 'SMTP_RECIPIENT_NOT_ACCEPTED');
  assert.equal(classifySmtpError(new Error('some raw text with secret@x.pl')), 'SMTP_ERROR');
});

test('maskEmail never reveals the full local part', () => {
  assert.equal(maskEmail('sender@gmail.com'), 'se***@gmail.com');
  assert.equal(maskEmail(''), '(brak)');
});
