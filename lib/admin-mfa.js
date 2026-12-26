'use strict';

const crypto = require('node:crypto');

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const OTP_DIGITS = 6;
const OTP_STEP_SECONDS = 30;

function base32Encode(buffer) {
  let bits = 0;
  let value = 0;
  let output = '';

  for (const byte of buffer) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
      value &= (1 << bits) - 1;
    }
  }

  if (bits > 0) output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  return output;
}

function base32Decode(value) {
  const input = String(value || '').replace(/=+$/g, '').toUpperCase();
  if (!input || !/^[A-Z2-7]+$/.test(input)) {
    throw new Error('Nieprawidłowy sekret TOTP.');
  }

  let bits = 0;
  let buffer = 0;
  const output = [];

  for (const character of input) {
    const index = BASE32_ALPHABET.indexOf(character);
    if (index < 0) throw new Error('Nieprawidłowy sekret TOTP.');
    buffer = (buffer << 5) | index;
    bits += 5;
    if (bits >= 8) {
      output.push((buffer >>> (bits - 8)) & 0xff);
      bits -= 8;
      buffer &= (1 << bits) - 1;
    }
  }

  return Buffer.from(output);
}

function generateSecret() {
  // 160 bits is the conventional authenticator-app secret length.
  return base32Encode(crypto.randomBytes(20));
}

function generateTotp(secret, nowMs = Date.now()) {
  const key = base32Decode(secret);
  const step = Math.floor(Math.floor(nowMs / 1000) / OTP_STEP_SECONDS);
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));

  const digest = crypto.createHmac('sha1', key).update(counter).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const binary = ((digest[offset] & 0x7f) << 24) |
    ((digest[offset + 1] & 0xff) << 16) |
    ((digest[offset + 2] & 0xff) << 8) |
    (digest[offset + 3] & 0xff);
  return String(binary % (10 ** OTP_DIGITS)).padStart(OTP_DIGITS, '0');
}

function verifyTotp(secret, submittedCode, options = {}) {
  const code = String(submittedCode || '').trim();
  if (!/^\d{6}$/.test(code)) return null;

  const nowMs = Number.isFinite(options.nowMs) ? options.nowMs : Date.now();
  const window = Number.isInteger(options.window) ? Math.max(0, Math.min(2, options.window)) : 1;
  const currentStep = Math.floor(Math.floor(nowMs / 1000) / OTP_STEP_SECONDS);
  const submitted = Buffer.from(code, 'ascii');
  let matchedStep = null;

  // Check the full accepted window instead of exiting on the first match.
  for (let offset = -window; offset <= window; offset += 1) {
    const step = currentStep + offset;
    if (step < 0) continue;
    const expected = Buffer.from(generateTotp(secret, step * OTP_STEP_SECONDS * 1000), 'ascii');
    if (submitted.length === expected.length && crypto.timingSafeEqual(submitted, expected)) {
      matchedStep = step;
    }
  }

  return matchedStep;
}

function buildOtpAuthUrl(secret, accountName, issuer = 'Głos Uczniów SLO7') {
  const label = encodeURIComponent(issuer + ':' + String(accountName || 'administrator'));
  const query = new URLSearchParams({
    secret,
    issuer,
    algorithm: 'SHA1',
    digits: String(OTP_DIGITS),
    period: String(OTP_STEP_SECONDS),
  });
  return 'otpauth://totp/' + label + '?' + query.toString();
}

function encryptionKey(appSecret) {
  const value = String(appSecret || '');
  if (value.length < 32) throw new Error('APP_SECRET musi mieć co najmniej 32 znaki.');
  return Buffer.from(crypto.hkdfSync(
    'sha256',
    Buffer.from(value, 'utf8'),
    Buffer.from('glos-uczniow/admin-mfa/v1', 'utf8'),
    Buffer.from('totp-secret-encryption', 'utf8'),
    32
  ));
}

function encryptSecret(secret, appSecret) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', encryptionKey(appSecret), iv);
  const ciphertext = Buffer.concat([cipher.update(String(secret), 'utf8'), cipher.final()]);
  return {
    secretCiphertext: ciphertext.toString('base64url'),
    secretIv: iv.toString('base64url'),
    secretTag: cipher.getAuthTag().toString('base64url'),
  };
}

function decryptSecret(record, appSecret) {
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    encryptionKey(appSecret),
    Buffer.from(record.secret_iv, 'base64url')
  );
  decipher.setAuthTag(Buffer.from(record.secret_tag, 'base64url'));
  return Buffer.concat([
    decipher.update(Buffer.from(record.secret_ciphertext, 'base64url')),
    decipher.final(),
  ]).toString('utf8');
}

function generateRecoveryCodes(count = 10) {
  const total = Math.max(1, Math.min(20, Number(count) || 10));
  return Array.from({ length: total }, () => {
    const hex = crypto.randomBytes(16).toString('hex').toUpperCase();
    return hex.match(/.{1,4}/g).join('-');
  });
}

function normalizeRecoveryCode(value) {
  const normalized = String(value || '').replace(/[\s-]/g, '').toUpperCase();
  return /^[A-F0-9]{32}$/.test(normalized) ? normalized : null;
}

function hashRecoveryCode(value, appSecret) {
  const normalized = normalizeRecoveryCode(value);
  if (!normalized) return null;
  return crypto.createHmac('sha256', String(appSecret)).update('glos-uczniow:admin-mfa-recovery:v1:' + normalized).digest('hex');
}

module.exports = {
  base32Decode,
  base32Encode,
  buildOtpAuthUrl,
  decryptSecret,
  encryptSecret,
  generateRecoveryCodes,
  generateSecret,
  generateTotp,
  hashRecoveryCode,
  normalizeRecoveryCode,
  verifyTotp,
};
