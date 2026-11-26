'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { API_URL, createBrevoMailer } = require('../lib/brevo-mailer');

test('Brevo wysyła żądanie HTTPS z kluczem w nagłówku i tekstem wiadomości', async () => {
  let request;
  const sendMail = createBrevoMailer({
    apiKey: 'x-test-api-key',
    senderEmail: 'noreply@example.edu',
    senderName: 'Głos Uczniów SLO7',
    fetchImpl: async (url, options) => {
      request = { url, options };
      return { ok: true, status: 201, json: async () => ({ messageId: 'test-message-id' }) };
    },
  });
  const result = await sendMail({
    to: 'student@example.edu',
    subject: 'Reset PIN-u',
    text: 'Jednorazowy link testowy.',
    html: '<p>Jednorazowy link testowy.</p>',
  });
  assert.equal(request.url, API_URL);
  assert.equal(request.options.method, 'POST');
  assert.equal(request.options.headers['api-key'], 'x-test-api-key');
  const payload = JSON.parse(request.options.body);
  assert.equal(payload.sender.email, 'noreply@example.edu');
  assert.equal(payload.to[0].email, 'student@example.edu');
  assert.equal(payload.textContent, 'Jednorazowy link testowy.');
  assert.equal('apiKey' in payload, false);
  assert.deepEqual(result, { messageId: 'test-message-id' });
});

test('Brevo odrzuca nieprawidłowy adres i bezpiecznie raportuje błąd HTTP', async () => {
  const sendMail = createBrevoMailer({
    apiKey: 'x-test-api-key',
    senderEmail: 'noreply@example.edu',
    fetchImpl: async () => ({ ok: false, status: 401, json: async () => ({ message: 'secret provider response' }) }),
  });
  await assert.rejects(() => sendMail({ to: 'invalid', subject: 'Test', text: 'body' }), /BREVO_MAIL_INVALID_MESSAGE/);
  await assert.rejects(() => sendMail({ to: 'student@example.edu', subject: 'Test', text: 'body' }), /BREVO_API_HTTP_401/);
});

test('Brevo wymaga sekretu, zweryfikowanego nadawcy i funkcji fetch', () => {
  assert.throws(() => createBrevoMailer({ senderEmail: 'noreply@example.edu' }), /BREVO_MAILER_NOT_CONFIGURED/);
  assert.throws(() => createBrevoMailer({ apiKey: 'key', senderEmail: 'not-an-email' }), /BREVO_MAILER_NOT_CONFIGURED/);
});
