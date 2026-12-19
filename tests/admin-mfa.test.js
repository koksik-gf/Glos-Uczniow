'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const {
  base32Decode,
  base32Encode,
  decryptSecret,
  encryptSecret,
  generateRecoveryCodes,
  generateSecret,
  generateTotp,
  hashRecoveryCode,
  normalizeRecoveryCode,
  verifyTotp,
} = require('../lib/admin-mfa');

const APP_SECRET = 'test-only-secret-that-is-long-enough-for-hkdf';

test('Base32 round-trip zachowuje wszystkie bajty', () => {
  for (const length of [1, 2, 5, 10, 20, 32]) {
    const source = crypto.randomBytes(length);
    const encoded = base32Encode(source);
    assert.deepEqual(base32Decode(encoded), source);
  }
});

test('TOTP odpowiada wektorowi RFC 6238 dla SHA-1 i 6 cyfr', () => {
  const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
  assert.equal(generateTotp(secret, 59000), '287082');
  assert.equal(verifyTotp(secret, '287082', { nowMs: 59000, window: 0 }), 1);
  assert.equal(verifyTotp(secret, '000000', { nowMs: 59000, window: 0 }), null);
});

test('generowany sekret jest zgodny z aplikacjami TOTP', () => {
  const secret = generateSecret();
  assert.equal(secret.length, 32);
  assert.equal(base32Decode(secret).length, 20);
  const now = 1_800_000_000_000;
  const token = generateTotp(secret, now);
  assert.match(token, /^\d{6}$/);
  assert.notEqual(verifyTotp(secret, token, { nowMs: now, window: 0 }), null);
});

test('sekret TOTP jest szyfrowany AES-256-GCM i wykrywa modyfikację', () => {
  const secret = generateSecret();
  const encrypted = encryptSecret(secret, APP_SECRET);
  assert.equal(decryptSecret({
    secret_ciphertext: encrypted.secretCiphertext,
    secret_iv: encrypted.secretIv,
    secret_tag: encrypted.secretTag,
  }, APP_SECRET), secret);

  // Flip an actual decoded authentication-tag byte rather than changing a
  // Base64URL character: some textual mutations can be non-canonical and may
  // decode to the same byte sequence on permissive decoders.
  const tamperedTagBytes = Buffer.from(encrypted.secretTag, 'base64url');
  tamperedTagBytes[0] ^= 0x01;
  const tampered = { ...encrypted, secretTag: tamperedTagBytes.toString('base64url') };
  assert.throws(() => decryptSecret({
    secret_ciphertext: tampered.secretCiphertext,
    secret_iv: tampered.secretIv,
    secret_tag: tampered.secretTag,
  }, APP_SECRET));
});

test('kody awaryjne są losowe, normalizowane i przechowywane jako HMAC', () => {
  const codes = generateRecoveryCodes(10);
  assert.equal(codes.length, 10);
  assert.equal(new Set(codes).size, 10);
  for (const code of codes) {
    assert.match(code, /^[A-F0-9]{4}(-[A-F0-9]{4}){7}$/);
    assert.equal(normalizeRecoveryCode(code.toLowerCase().replace(/-/g, ' ')), code.replace(/-/g, ''));
    const hash = hashRecoveryCode(code, APP_SECRET);
    assert.match(hash, /^[a-f0-9]{64}$/);
    assert.notEqual(hash, code);
  }
  assert.equal(normalizeRecoveryCode('not-a-recovery-code'), null);
  assert.equal(hashRecoveryCode('not-a-recovery-code', APP_SECRET), null);
  assert.notEqual(hashRecoveryCode(codes[0], APP_SECRET), hashRecoveryCode(codes[0], APP_SECRET + '-other'));
});
