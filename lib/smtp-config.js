'use strict';

function normalizeSmtpPassword(value) {
  return String(value || '').replace(/\s+/g, '');
}

// Port 465 = implicit TLS. If SMTP_SECURE is not set explicitly, infer it from the port
// so that SMTP_PORT=465 without SMTP_SECURE does not silently try plaintext + STARTTLS.
function resolveSmtpSecure(env = process.env) {
  const raw = String(env.SMTP_SECURE == null ? '' : env.SMTP_SECURE).trim().toLowerCase();
  if (raw === 'true' || raw === '1') return true;
  if (raw === 'false' || raw === '0') return false;
  return Number(env.SMTP_PORT || 587) === 465;
}

function buildSmtpTransportOptions(env = process.env) {
  return {
    host: String(env.SMTP_HOST || '').trim(),
    port: Number(env.SMTP_PORT || 587),
    secure: resolveSmtpSecure(env),
    auth: { user: String(env.SMTP_USER || '').trim(), pass: normalizeSmtpPassword(env.SMTP_PASS || '') },
    connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 15000,
  };
}

// Maps a Nodemailer error to a stable, secret-free code. Auth and connection problems are
// configuration problems (retrying with backoff makes sense, but they must not be confused
// with a rejected recipient).
function classifySmtpError(err) {
  if (!err) return 'SMTP_ERROR';
  const message = String(err.message || '');
  if (/^(SMTP_|PIN_RECOVERY_|RECOVERY_)[A-Z_]+$/.test(message)) return message;
  const code = String(err.code || '');
  const responseCode = Number(err.responseCode || 0);
  if (code === 'EAUTH' || responseCode === 535 || responseCode === 534 || /5\.7\.8|5\.7\.9|Username and Password not accepted/i.test(message)) {
    return 'SMTP_AUTH_FAILED';
  }
  if (code === 'EENVELOPE' || [550, 551, 553].includes(responseCode)) return 'SMTP_RECIPIENT_REJECTED';
  if (['ECONNECTION', 'ETIMEDOUT', 'ESOCKET', 'EDNS', 'ECONNREFUSED', 'ECONNRESET', 'ETLS'].includes(code)) return 'SMTP_CONNECTION_FAILED';
  if (responseCode >= 400 && responseCode < 500) return 'SMTP_TEMPORARY_FAILURE';
  return 'SMTP_ERROR';
}

// Configuration-level failures: do not burn delivery attempts, the job waits for a fixed config.
function isSmtpConfigurationFailure(code) {
  return code === 'SMTP_AUTH_FAILED' || code === 'SMTP_CONNECTION_FAILED' || code === 'SMTP_NOT_CONFIGURED';
}

function maskEmail(value) {
  const [local, domain] = String(value || '').split('@');
  if (!domain) return '(brak)';
  return (local.slice(0, 2) || '') + '***@' + domain;
}

module.exports = { normalizeSmtpPassword, resolveSmtpSecure, buildSmtpTransportOptions, classifySmtpError, isSmtpConfigurationFailure, maskEmail };
