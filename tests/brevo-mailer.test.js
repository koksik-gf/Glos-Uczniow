'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { API_URL, createBrevoMailer } = require('../lib/brevo-mailer');

test('Brevo sends HTTPS mail using the verified sender, text and HTML', async () => {
  let request;
  const sendMail = createBrevoMailer({
    apiKey: 'test-api-key-never-real',
    senderEmail: 'powiadomienia@example.test',
    senderName: 'Głos Uczniów SLO7',
    fetchImpl: async (url, options) => {
      request = { url, options };
      return { ok: true, status: 201, json: async () => ({ messageId: 'brevo-test-message' }) };
    },
  });

  const result = await sendMail({
    from: 'Untrusted override <attacker@example.test>',
    to: 'student@example.test',
    subject: 'Reset hasła administratora',
    text: 'Ustaw nowe hasło: https://example.test/?reset=one-time-token',
    html: '<p><a href="https://example.test/?reset=one-time-token">Ustaw nowe hasło</a></p>',
  });

  assert.equal(request.url, API_URL);
  assert.equal(request.options.method, 'POST');
  assert.equal(request.options.headers['api-key'], 'test-api-key-never-real');
  const payload = JSON.parse(request.options.body);
  assert.deepEqual(payload.sender, { name: 'Głos Uczniów SLO7', email: 'powiadomienia@example.test' });
  assert.equal(payload.to[0].email, 'student@example.test');
  assert.equal(payload.textContent, 'Ustaw nowe hasło: https://example.test/?reset=one-time-token');
  assert.equal(payload.htmlContent, '<p><a href="https://example.test/?reset=one-time-token">Ustaw nowe hasło</a></p>');
  assert.equal('apiKey' in payload, false);
  assert.deepEqual(result, { messageId: 'brevo-test-message' });
});

test('Brevo accepts a Nodemailer-style recipient array', async () => {
  let payload;
  const sendMail = createBrevoMailer({
    apiKey: 'test-api-key',
    senderEmail: 'powiadomienia@example.test',
    fetchImpl: async (_url, options) => {
      payload = JSON.parse(options.body);
      return { ok: true, status: 201, json: async () => ({ messageId: 'array-recipient' }) };
    },
  });
  await sendMail({ to: [{ email: 'user@example.test', name: 'Test Student' }], subject: 'Powiadomienie', text: 'Treść wiadomości' });
  assert.equal(payload.to[0].email, 'user@example.test');
});

test('Brevo returns safe stable errors for API and network failures', async () => {
  const apiFailure = createBrevoMailer({
    apiKey: 'test-api-key',
    senderEmail: 'powiadomienia@example.test',
    fetchImpl: async () => ({ ok: false, status: 401, json: async () => ({ message: 'do not expose provider response' }) }),
  });
  await assert.rejects(() => apiFailure({ to: 'user@example.test', subject: 'Test', text: 'Treść' }),
    (error) => error.message === 'BREVO_API_HTTP_401' && !error.message.includes('provider response'));

  const networkFailure = createBrevoMailer({
    apiKey: 'test-api-key',
    senderEmail: 'powiadomienia@example.test',
    fetchImpl: async () => { throw new Error('sensitive network detail'); },
  });
  await assert.rejects(() => networkFailure({ to: 'user@example.test', subject: 'Test', text: 'Treść' }), /BREVO_NETWORK_ERROR/);
});

test('Brevo validates sender settings and message data before sending', async () => {
  assert.throws(() => createBrevoMailer({ senderEmail: 'invalid' }), /BREVO_MAILER_NOT_CONFIGURED/);
  const sendMail = createBrevoMailer({
    apiKey: 'test-api-key',
    senderEmail: 'powiadomienia@example.test',
    fetchImpl: async () => ({ ok: true, status: 201, json: async () => ({}) }),
  });
  await assert.rejects(() => sendMail({ to: 'not-an-email', subject: 'Test', text: 'Treść' }), /BREVO_MAIL_INVALID_MESSAGE/);
  await assert.rejects(() => sendMail({ to: 'user@example.test', subject: '', text: 'Treść' }), /BREVO_MAIL_INVALID_MESSAGE/);
});
