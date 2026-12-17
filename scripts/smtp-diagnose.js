#!/usr/bin/env node
'use strict';
// Bezpieczna diagnostyka SMTP (uruchamiać w Render Shell lub lokalnie z własnym .env).
//   node scripts/smtp-diagnose.js                 -> kompletność konfiguracji + połączenie + uwierzytelnienie
//   node scripts/smtp-diagnose.js --to=adres@x.pl -> dodatkowo jedna wiadomość testowa (bez PIN-u)
// Skrypt nigdy nie wypisuje hasła ani pełnego adresu nadawcy.
require('dotenv').config();
const nodemailer = require('nodemailer');
const { buildSmtpTransportOptions, classifySmtpError, maskEmail } = require('../lib/smtp-config');

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const arg = (name) => (process.argv.find((a) => a.startsWith('--' + name + '=')) || '').split('=').slice(1).join('=');

(async () => {
  const opts = buildSmtpTransportOptions(process.env);
  const mailFrom = String(process.env.MAIL_FROM || '').trim();
  const fromEmail = ((mailFrom.match(/<([^>]+)>/) || [null, mailFrom])[1] || '').trim().toLowerCase();
  const user = opts.auth.user.toLowerCase();
  const passLen = opts.auth.pass.length;
  const report = {
    host: opts.host || '(brak)', port: opts.port, secure: opts.secure,
    user: maskEmail(user), passLength: passLen, mailFrom: maskEmail(fromEmail),
  };
  const warnings = [];
  if (!opts.host || !user || !passLen || !emailPattern.test(fromEmail)) warnings.push('KONFIGURACJA_NIEKOMPLETNA');
  if (opts.host === 'smtp.gmail.com') {
    if (!emailPattern.test(user)) warnings.push('SMTP_USER musi być pełnym adresem konta Google');
    if (passLen !== 16) warnings.push('Hasło aplikacji Google ma 16 znaków (bez spacji) — obecna długość: ' + passLen + '. Prawdopodobnie ustawiono zwykłe hasło konta lub inny klucz.');
    if (opts.port === 465 && !opts.secure) warnings.push('Port 465 wymaga SMTP_SECURE=true');
    if (opts.port === 587 && opts.secure) warnings.push('Port 587 wymaga SMTP_SECURE=false (STARTTLS)');
    if (fromEmail && user && fromEmail !== user) warnings.push('MAIL_FROM różni się od SMTP_USER — Gmail może nadpisać nadawcę (dozwolone tylko dla zweryfikowanego aliasu „Wyślij jako”).');
  }
  console.log('[smtp-diagnose] konfiguracja:', JSON.stringify(report));
  warnings.forEach((w) => console.log('[smtp-diagnose] UWAGA:', w));
  if (warnings.includes('KONFIGURACJA_NIEKOMPLETNA')) process.exit(2);

  const transporter = nodemailer.createTransport(opts);
  try {
    await transporter.verify();
    console.log('[smtp-diagnose] OK: połączenie TLS i uwierzytelnienie przyjęte przez serwer.');
  } catch (err) {
    console.log('[smtp-diagnose] BŁĄD verify:', classifySmtpError(err), 'responseCode=' + (err.responseCode || '-'), 'code=' + (err.code || '-'));
    process.exit(3);
  }
  const to = arg('to').trim().toLowerCase();
  if (!to) return;
  if (!emailPattern.test(to)) { console.log('[smtp-diagnose] niepoprawny --to'); process.exit(2); }
  const marker = 'SLO7-DIAG-' + Date.now();
  try {
    const info = await transporter.sendMail({
      from: mailFrom, to,
      subject: 'Test SMTP — Głos Uczniów SLO7 (' + marker + ')',
      text: 'Wiadomość diagnostyczna. Nie zawiera PIN-u. Znacznik: ' + marker,
    });
    const accepted = (info.accepted || []).map((a) => String(a).toLowerCase());
    console.log('[smtp-diagnose] serwer przyjął wiadomość:', accepted.includes(to) ? 'TAK' : 'NIE',
      '| rejected=' + (info.rejected || []).length, '| response=' + String(info.response || '').slice(0, 60), '| znacznik=' + marker);
    console.log('[smtp-diagnose] Przyjęcie przez SMTP ≠ dostarczenie. Sprawdź skrzynkę ' + maskEmail(to) + ' (także Spam) i wyszukaj znacznik.');
    if (!accepted.includes(to)) process.exit(4);
  } catch (err) {
    console.log('[smtp-diagnose] BŁĄD sendMail:', classifySmtpError(err), 'responseCode=' + (err.responseCode || '-'));
    process.exit(4);
  }
})();
