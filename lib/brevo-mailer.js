'use strict';

const API_URL = 'https://api.brevo.com/v3/smtp/email';

function createBrevoMailer(options = {}) {
  const apiKey = String(options.apiKey || '').trim();
  const senderEmail = String(options.senderEmail || '').trim().toLowerCase();
  const senderName = String(options.senderName || 'Głos Uczniów SLO7').trim();
  const fetchImpl = options.fetchImpl || globalThis.fetch;

  if (!apiKey || !/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(senderEmail) || typeof fetchImpl !== 'function') {
    throw new Error('BREVO_MAILER_NOT_CONFIGURED');
  }

  return async function sendMail(message) {
    const recipientValue = Array.isArray(message && message.to) ? message.to[0] && message.to[0].email : message && message.to;
    const recipient = String(recipientValue || '').trim().toLowerCase();
    const subject = String(message && message.subject || '').trim();
    const textContent = String(message && message.text || '').trim();
    const htmlContent = String(message && message.html || '').trim();

    if (!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(recipient) || !subject || (!textContent && !htmlContent)) {
      throw new Error('BREVO_MAIL_INVALID_MESSAGE');
    }

    // Use only the sender verified in Brevo; never let a queued message override it.
    const payload = {
      sender: { name: senderName, email: senderEmail },
      to: [{ email: recipient }],
      subject,
      tags: ['glos-uczniow-recovery'],
    };
    if (textContent) payload.textContent = textContent;
    if (htmlContent) payload.htmlContent = htmlContent;

    let response;
    try {
      response = await fetchImpl(API_URL, {
        method: 'POST',
        headers: {
          accept: 'application/json',
          'api-key': apiKey,
          'content-type': 'application/json',
        },
        body: JSON.stringify(payload),
        signal: typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
          ? AbortSignal.timeout(15000)
          : undefined,
      });
    } catch (_) {
      throw new Error('BREVO_NETWORK_ERROR');
    }

    if (!response || !response.ok) {
      const status = Number(response && response.status || 0);
      throw new Error('BREVO_API_HTTP_' + status);
    }

    let data = {};
    try { data = await response.json(); } catch (_) {}
    return { messageId: data.messageId || null };
  };
}

module.exports = { API_URL, createBrevoMailer };
