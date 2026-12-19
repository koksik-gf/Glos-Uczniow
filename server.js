require('dotenv').config();
require('express-async-errors');
const crypto = require('node:crypto');
const path = require('node:path');
const express = require('express');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const bcrypt = require('bcryptjs');
const nodemailer = require('nodemailer');
const { normalizeSmtpPassword, buildSmtpTransportOptions, classifySmtpError, isSmtpConfigurationFailure } = require('./lib/smtp-config');
const db = require('./db');
const { isValidEventDateTime } = require('./lib/event-validation');
const { hasPermission, permissionsForRole } = require('./lib/permissions');
const { normalizeCspReports } = require('./lib/csp-report');

// Use bcryptjs' asynchronous APIs for request-time work so a cohort of students
// cannot block the Express event loop while passwords/PINs are being checked or hashed.
function hashCredential(value, rounds = 12) {
  return new Promise((resolve, reject) => {
    bcrypt.hash(String(value), rounds, (error, hash) => {
      if (error) return reject(error);
      resolve(hash);
    });
  });
}

function compareCredential(value, hash) {
  return new Promise((resolve, reject) => {
    bcrypt.compare(String(value), hash, (error, matched) => {
      if (error) return reject(error);
      resolve(matched);
    });
  });
}

// Random dummy hash equalizes bcrypt work for missing, inactive, locked and unactivated accounts.
// It is created once at startup, never from a request, and is never used to authenticate a user.
const DUMMY_CREDENTIAL_HASH = bcrypt.hashSync(crypto.randomBytes(32).toString('hex'), 12);

const app = express();
const PORT = Number(process.env.PORT || 3000);
const SESSION_MS = 12 * 60 * 60 * 1000; // 12 h for a non-persistent browser session
const REMEMBER_SESSION_MS = 30 * 24 * 60 * 60 * 1000; // explicit Remember me: 30 days
const APP_SECRET = process.env.APP_SECRET || 'development-only-change-me';
const isProd = process.env.NODE_ENV === 'production';
const appBaseUrl = String(process.env.APP_BASE_URL || '').trim();
const configuredOrigin = (() => {
  if (!appBaseUrl) return null;
  try {
    const parsed = new URL(appBaseUrl);
    const allowedProtocols = isProd ? ['https:'] : ['https:', 'http:'];
    if (!allowedProtocols.includes(parsed.protocol) || parsed.username || parsed.password ||
        parsed.pathname !== '/' || parsed.search || parsed.hash) return null;
    return parsed.origin;
  } catch {
    return null;
  }
})();
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const normEmail = (value) => String(value || '').trim().toLowerCase();
const normIdentity = (value) => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const normClass = (value) => String(value || '').toUpperCase().replace(/\s+/g, '');
const smtpHost = String(process.env.SMTP_HOST || '').trim();
const smtpUser = String(process.env.SMTP_USER || '').trim();
const smtpPass = normalizeSmtpPassword(process.env.SMTP_PASS || '');
const mailFrom = String(process.env.MAIL_FROM || '').trim();
const mailFromEmail = normEmail(process.env.MAIL_FROM_EMAIL || ((mailFrom.match(/<([^>]+)>/) || [null, mailFrom])[1]));
const smtpConfigured = Boolean(smtpHost && smtpHost !== 'smtp.example.com' && smtpUser && !smtpUser.startsWith('replace-with-') && smtpPass && emailPattern.test((mailFrom.match(/<([^>]+)>/) || [null, mailFrom])[1]));
const mailer = smtpConfigured ? nodemailer.createTransport(buildSmtpTransportOptions(process.env)) : null;
if (mailer && process.env.NODE_ENV !== 'test' && process.env.SMTP_VERIFY_ON_START !== '0') {
  // Secret-free startup probe: proves TLS + AUTH, not delivery.
  mailer.verify().then(() => console.info('[smtp] verify OK (connection and authentication accepted)'))
    .catch((err) => console.error('[smtp] verify failed: ' + classifySmtpError(err) + ' responseCode=' + (err && err.responseCode ? err.responseCode : '-')));
}
// Manual PIN recovery and existing recovery mail use SMTP only. Brevo is intentionally disabled.
const recoveryEmailProvider = String(process.env.RECOVERY_EMAIL_PROVIDER || 'smtp').trim().toLowerCase();
const recoveryAdminEmail = normEmail(process.env.RECOVERY_ADMIN_EMAIL || '');
const recoveryConfigured = () => recoveryEmailProvider === 'smtp' && Boolean(mailer && mailFrom && (!isProd || configuredOrigin));
async function sendRecoveryEmail(message) {
  if (recoveryEmailProvider !== 'smtp' || !mailer) throw new Error('SMTP_NOT_CONFIGURED');
  const info = await mailer.sendMail(message);
  const recipient = normEmail(message.to);
  const accepted = Array.isArray(info && info.accepted) ? info.accepted.map(normEmail) : [];
  const rejected = Array.isArray(info && info.rejected) ? info.rejected.map(normEmail) : [];
  if (rejected.includes(recipient) || (accepted.length && !accepted.includes(recipient))) {
    throw new Error('SMTP_RECIPIENT_NOT_ACCEPTED');
  }
  if (!accepted.length) throw new Error('SMTP_ACCEPTANCE_NOT_CONFIRMED');
  return info;
}
if (isProd && (!process.env.APP_SECRET || APP_SECRET.length < 32 || APP_SECRET === 'development-only-change-me' || APP_SECRET.startsWith('replace-with-'))) {
  console.error('Brak bezpiecznego APP_SECRET. Ustaw w hostingu losowy sekret o długości co najmniej 32 znaków.');
  process.exit(1);
}
if (isProd && !configuredOrigin) {
  console.error('Brak prawidłowego APP_BASE_URL. W produkcji ustaw kanoniczny adres HTTPS bez ścieżki.');
  process.exit(1);
}

app.disable('x-powered-by');
// Docelowy hosting działa za jednym zaufanym reverse proxy.
if (process.env.TRUST_PROXY === '1' || process.env.NODE_ENV === 'production') app.set('trust proxy', 1);
// CSP w trybie Report-Only pozwala wykrywać naruszenia bez blokowania obecnego interfejsu.
app.use(helmet({
  contentSecurityPolicy: {
    reportOnly: true,
    directives: {
      reportUri: ['/api/security/csp-report'],
      defaultSrc: ["'self'"],
      baseUri: ["'self'"],
      objectSrc: ["'none'"],
      frameAncestors: ["'none'"],
      formAction: ["'self'"],
      imgSrc: ["'self'", "data:", "https:"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      scriptSrc: ["'self'", "'unsafe-inline'"],
      connectSrc: ["'self'"],
      workerSrc: ["'self'"],
      upgradeInsecureRequests: isProd ? [] : null,
    },
  },
  crossOriginEmbedderPolicy: false,
}));
// Dane sesji, uczniów i ankiet nie mogą być przechowywane w cache HTTP.
app.use('/api', (_req, res, next) => { res.set('Cache-Control', 'no-store, private, max-age=0'); res.set('Pragma', 'no-cache'); next(); });

// CSP reports are unauthenticated by design: browsers may omit Origin on report requests.
// Keep the endpoint small, rate-limited and deliberately blind to URLs, samples and policy text.
const cspReportLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { ok: true },
});
app.post('/api/security/csp-report',
  cspReportLimiter,
  express.json({
    limit: '16kb',
    type: ['application/csp-report', 'application/reports+json', 'application/json'],
  }),
  (req, res) => {
    for (const violation of normalizeCspReports(req.body)) {
      console.warn('[security.csp] violation ' + JSON.stringify(violation));
    }
    return res.status(204).end();
  },
  (err, _req, res, next) => {
    if (err?.type === 'entity.parse.failed' || err?.type === 'entity.too.large') {
      return res.status(400).end();
    }
    return next(err);
  }
);

app.use(express.json({ limit: '300kb' }));
app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'] }));

const cookieName = isProd ? '__Host-glos_session' : 'glos_session';
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
const sign = (s) => crypto.createHmac('sha256', APP_SECRET).update(s).digest('hex');
function setCookie(res, token, rememberMe = false, ttlMs = SESSION_MS) {
  const payload = `${token}.${sign(token)}`;
  const persistence = rememberMe ? `; Max-Age=${Math.floor(ttlMs / 1000)}` : '';
  res.setHeader('Set-Cookie', `${cookieName}=${payload}; Path=/; HttpOnly; SameSite=Lax${persistence}${isProd ? '; Secure' : ''}`);
}
function clearCookie(res) {
  res.setHeader('Set-Cookie', `${cookieName}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${isProd ? '; Secure' : ''}`);
}
function readCookie(req) {
  const raw = req.headers.cookie || '';
  const item = raw.split(';').map(x => x.trim()).find(x => x.startsWith(cookieName + '='));
  if (!item) return null;
  let value;
  try { value = decodeURIComponent(item.slice(cookieName.length + 1)); } catch { return null; }
  const idx = value.lastIndexOf('.');
  if (idx < 1) return null;
  const token = value.slice(0, idx), signature = value.slice(idx + 1);
  const expected = sign(token);
  if (signature.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) return null;
  return token;
}
async function auth(req, res, next) {
  const token = readCookie(req);
  if (!token) return res.status(401).json({ message: 'Zaloguj się ponownie.' });
  const session = await db.prepare(`SELECT u.*,s.must_change_pin,CASE WHEN u.role='student' AND COALESCE(s.must_change_pin,0)=0 AND EXISTS (SELECT 1 FROM council_memberships cm WHERE cm.user_id=u.id AND cm.active=1) THEN 'council' ELSE u.role END AS effective_role FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>?`).get(sha256(token), Math.floor(Date.now() / 1000));
  if (!session || !session.active) {
    if (session) await db.prepare('DELETE FROM sessions WHERE token_hash=?').run(sha256(token));
    clearCookie(res);
    return res.status(401).json({ message: 'Sesja wygasła. Zaloguj się ponownie.' });
  }
  session.role = session.effective_role || session.role;
  delete session.effective_role;
  req.user = session;
  req.sessionHash = sha256(token);
  req.mustChangePin = Number(session.must_change_pin || 0) === 1;
  await db.prepare('DELETE FROM sessions WHERE expires_at<=?').run(Math.floor(Date.now() / 1000));
  if (req.mustChangePin) {
    const allowed = (req.method === 'GET' && req.path === '/api/recovery/temporary-pin/status') ||
      (req.method === 'POST' && req.path === '/api/recovery/temporary-pin/change') ||
      (req.method === 'POST' && req.path === '/api/logout');
    if (!allowed) return res.status(403).json({ code: 'PIN_CHANGE_REQUIRED', message: 'Przed przejściem do aplikacji ustaw własny PIN.' });
  }
  next();
}
function role(expected) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ message: 'Zaloguj się ponownie.' });
    if (req.user.role !== expected) return res.status(403).json({ message: 'Brak uprawnień do tej czynności.' });
    next();
  };
}
function requirePermission(permission) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ message: 'Zaloguj się ponownie.' });
    if (!hasPermission(req.user.role, permission)) {
      return res.status(403).json({ message: 'Brak uprawnień do tej czynności.' });
    }
    next();
  };
}
function sameOrigin(req, res, next) {
  const origin = req.get('origin');
  if (!origin) {
    if (isProd) return res.status(403).json({ message: 'Brak informacji o pochodzeniu żądania.' });
    return next();
  }
  try {
    const parsed = new URL(origin);
    const expectedOrigin = isProd ? configuredOrigin : `${req.protocol}://${req.get('host')}`;
    if (!['https:', 'http:'].includes(parsed.protocol) || parsed.origin !== expectedOrigin) {
      return res.status(403).json({ message: 'Odrzucono żądanie z obcej witryny.' });
    }
  } catch {
    return res.status(403).json({ message: 'Nieprawidłowe źródło żądania.' });
  }
  next();
}
// A school may have 110+ students behind one public IP. Count only failed network attempts;
// successful logins are excluded; durable per-account lockout remains in the users table.
const SHARED_NETWORK_AUTH_FAILURE_LIMIT = 150;
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: SHARED_NETWORK_AUTH_FAILURE_LIMIT,
  skipSuccessfulRequests: true,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: (_req, res) => {
    console.warn('[auth.login] rejected: network_rate_limit');
    return res.status(429).json({ message: 'Za dużo nieudanych prób logowania z tej sieci. Spróbuj ponownie za kilkanaście minut.' });
  },
});
const writeLimiter = rateLimit({ windowMs: 60 * 1000, limit: 100, standardHeaders: 'draft-7', legacyHeaders: false, message: { message: 'Zbyt wiele żądań. Spróbuj ponownie za chwilę.' } });
const recoveryLimiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 100, standardHeaders: 'draft-7', legacyHeaders: false, message: { message: 'Zbyt wiele prób odzyskiwania z tej sieci. Spróbuj ponownie później.' } });
const recoveryRequestLimiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 250, standardHeaders: 'draft-7', legacyHeaders: false, message: { message: 'Zbyt wiele próśb o wysłanie linku z tej sieci. Spróbuj ponownie później.' } });
const manualPinRecoveryLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 250,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { message: 'Zbyt wiele zgłoszeń z tej sieci. Spróbuj ponownie później.' },
});
const recoveryCompleteLimiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 350, standardHeaders: 'draft-7', legacyHeaders: false, message: { message: 'Zbyt wiele prób zatwierdzenia resetu z tej sieci. Spróbuj ponownie później.' } });
const registrationLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: SHARED_NETWORK_AUTH_FAILURE_LIMIT,
  skipSuccessfulRequests: true,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: (_req, res) => {
    console.warn('[auth.registration] rejected: network_rate_limit');
    return res.status(429).json({ message: 'Za dużo nieudanych prób aktywacji z tej sieci. Spróbuj ponownie za 15 minut.' });
  },
});
const isConstraintError = (err) => Boolean(err && (String(err.code || '').startsWith('23') || String(err.code || '').includes('SQLITE_CONSTRAINT')));
const jparse = (text, fallback) => { try { return JSON.parse(text); } catch { return fallback; } };
const bodyText = (v, max = 2000) => typeof v === 'string' ? v.trim().slice(0, max) : '';
const bodyInt = (v, min, max, fallback = min) => { const n = Number(v); return Number.isInteger(n) && n >= min && n <= max ? n : fallback; };
const normCode = (s) => String(s || '').trim().toUpperCase().replace(/\s+/g, '');
const codeAlphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const randomChar = () => codeAlphabet[crypto.randomInt(0, codeAlphabet.length)];
const randomPin = () => String(crypto.randomInt(100000, 1000000));
const validEmail = (value) => emailPattern.test(normEmail(value)) && normEmail(value).length <= 254;
const GENERIC_CREDENTIAL_RECOVERY = 'Jeśli dane są zgodne z aktywnym kontem i adres jest dostępny, na przypisany e-mail zostanie wysłana wiadomość z bezpiecznym linkiem do ustawienia nowego hasła administratora lub PIN-u ucznia.';
const GENERIC_CODE_RECOVERY = 'Jeśli dane są zgodne z aktywnym, zarejestrowanym kontem ucznia, na przypisany e-mail zostanie wysłana wiadomość z kodem logowania.';
const GENERIC_REGISTRATION_ERROR = 'Nie można aktywować konta. Sprawdź kod ucznia albo skontaktuj się z administratorem szkoły.';
async function reserveRecoveryEmail(userId, purpose, now = Math.floor(Date.now() / 1000)) {
  return db.transaction(async () => {
    // Serialize requests for the same account so simultaneous clicks cannot bypass its cooldown.
    if (db.isPostgres) await db.prepare('SELECT id FROM users WHERE id=? FOR UPDATE').get(userId);
    await db.prepare('DELETE FROM recovery_mail_events WHERE created_at<?').run(now - 90 * 24 * 60 * 60);
    const stats = await db.prepare('SELECT COUNT(*) AS total, MAX(created_at) AS lastSent FROM recovery_mail_events WHERE user_id=? AND purpose=? AND created_at>?').get(userId, purpose, now - 60 * 60);
    if (Number(stats.total) >= 5 || (stats.lastSent && Number(stats.lastSent) > now - 60)) return false;
    await db.prepare('INSERT INTO recovery_mail_events(user_id,purpose,created_at) VALUES(?,?,?)').run(userId, purpose, now);
    return true;
  }).immediate();
}
function sendRecoveryMailLater(user, purpose, token, req) {
  const baseUrl = configuredOrigin || `${req.protocol}://${req.get('host')}`;
  setImmediate(async () => {
    try {
      let subject, text, html;
      if (purpose === 'pin_reset') {
        const link = `${baseUrl}/?reset=${encodeURIComponent(token)}`;
        const isAdmin = user.role === 'admin';
        subject = isAdmin ? 'Reset hasła administratora — Głos Uczniów SLO7' : 'Reset PIN-u — Głos Uczniów SLO7';
        text = isAdmin
          ? `Otrzymaliśmy prośbę o zmianę hasła administratora Głosu Uczniów SLO7. Ustaw nowe, unikalne hasło (co najmniej 12 znaków) pod tym adresem: ${link}\n\nLink wygaśnie za 30 minut. Jeśli nie proszono o reset, zignoruj tę wiadomość.`
          : `Otrzymaliśmy prośbę o zmianę PIN-u do Głosu Uczniów SLO7. Ustaw nowy PIN (6–12 cyfr) pod tym adresem: ${link}\n\nLink wygaśnie za 30 minut. Jeśli nie proszono o reset, zignoruj tę wiadomość.`;
        html = isAdmin
          ? `<p>Otrzymaliśmy prośbę o zmianę hasła administratora Głosu Uczniów SLO7.</p><p><a href="${link}">Ustaw nowe hasło</a> (co najmniej 12 znaków).</p><p>Link wygaśnie za 30 minut. Jeśli nie proszono o reset, zignoruj tę wiadomość.</p>`
          : `<p>Otrzymaliśmy prośbę o zmianę PIN-u do Głosu Uczniów SLO7.</p><p><a href="${link}">Ustaw nowy PIN</a> (6–12 cyfr).</p><p>Link wygaśnie za 30 minut. Jeśli nie proszono o reset, zignoruj tę wiadomość.</p>`;
      } else {
        subject = 'Przypomnienie kodu ucznia — Głos Uczniów SLO7';
        text = `Twój kod logowania do Głosu Uczniów SLO7 to: ${user.login_code}\n\nJeśli nie prosiłeś/prosiłaś o przypomnienie kodu, możesz zignorować tę wiadomość.`;
        html = `<p>Twój kod logowania do Głosu Uczniów SLO7:</p><p style="font-size:22px;font-weight:bold">${user.login_code}</p><p>Jeśli nie prosiłeś/prosiłaś o przypomnienie kodu, możesz zignorować tę wiadomość.</p>`;
      }
      await sendRecoveryEmail({ from: mailFrom, to: user.email, subject, text, html });
      console.info(`[recovery.mail] sent: ${purpose}`);
    } catch (err) {
      console.error('[recovery.mail] wysyłka nieudana: ' + classifySmtpError(err));
      try {
        if (purpose === 'pin_reset') await db.prepare('DELETE FROM recovery_tokens WHERE token_hash=? AND used_at IS NULL').run(sha256(token));
      } catch (cleanupError) { console.error('Nie udało się unieważnić tokenu odzyskiwania.'); }
    }
  });
}

// Durable PIN-recovery email queue. The bearer token is encrypted with AES-256-GCM at rest.
function recoveryEncryptionKey() {
  return crypto.createHash('sha256').update('glos-uczniow:recovery-mail:v1:' + APP_SECRET).digest();
}
function encryptRecoveryToken(token) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', recoveryEncryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()]);
  return {
    tokenCiphertext: encrypted.toString('base64url'),
    tokenIv: iv.toString('base64url'),
    tokenTag: cipher.getAuthTag().toString('base64url'),
  };
}
function decryptRecoveryToken(job) {
  const decipher = crypto.createDecipheriv('aes-256-gcm', recoveryEncryptionKey(), Buffer.from(job.token_iv, 'base64url'));
  decipher.setAuthTag(Buffer.from(job.token_tag, 'base64url'));
  return Buffer.concat([
    decipher.update(Buffer.from(job.token_ciphertext, 'base64url')),
    decipher.final(),
  ]).toString('utf8');
}
async function claimRecoveryMailJob(now = Math.floor(Date.now() / 1000)) {
  return db.transaction(async () => {
    const sql = db.isPostgres
      ? "SELECT * FROM recovery_mail_queue WHERE expires_at>? AND ((status='queued' AND available_at<=?) OR (status='processing' AND locked_until<=?)) ORDER BY available_at,id LIMIT 1 FOR UPDATE SKIP LOCKED"
      : "SELECT * FROM recovery_mail_queue WHERE expires_at>? AND ((status='queued' AND available_at<=?) OR (status='processing' AND locked_until<=?)) ORDER BY available_at,id LIMIT 1";
    const job = await db.prepare(sql).get(now, now, now);
    if (!job) return null;
    await db.prepare("UPDATE recovery_mail_queue SET status='processing',attempts=attempts+1,locked_until=? WHERE id=?")
      .run(now + 90, job.id);
    return { ...job, attempts: Number(job.attempts) + 1 };
  }).immediate();
}
async function expireStaleRecoveryMailJobs(now = Math.floor(Date.now() / 1000)) {
  const result = await db.prepare("UPDATE recovery_mail_queue SET status='failed',locked_until=NULL,token_ciphertext=NULL,token_iv=NULL,token_tag=NULL,last_error='mail_queue_expired' WHERE status IN ('queued','processing') AND expires_at<=?").run(now);
  return Number(result && result.changes || 0);
}

let shutdownRequested = false;
let recoveryMailWorkerBusy = false;
async function processRecoveryMailQueue(sendMail = (message) => sendRecoveryEmail(message)) {
  if (recoveryMailWorkerBusy) return;
  recoveryMailWorkerBusy = true;
  try {
    await expireStaleRecoveryMailJobs();
    if (!recoveryConfigured()) return;
    const batchSize = Math.max(1, Math.min(10, Number(process.env.RECOVERY_MAIL_BATCH_SIZE) || 5));
    for (let index = 0; index < batchSize && !shutdownRequested; index += 1) {
      const job = await claimRecoveryMailJob();
      if (!job) break;
      let rawToken = null;
      const now = Math.floor(Date.now() / 1000);
      try {
        rawToken = decryptRecoveryToken(job);
        if (Number(job.expires_at) <= now) throw new Error('RECOVERY_TOKEN_EXPIRED');
        const stillValid = await db.prepare("SELECT u.role FROM recovery_tokens t JOIN users u ON u.id=t.user_id WHERE t.token_hash=? AND t.user_id=? AND t.purpose='pin_reset' AND t.used_at IS NULL AND t.expires_at>? AND u.active=1 AND lower(u.email)=lower(?)")
          .get(sha256(rawToken), job.user_id, now, job.recipient_email);
        if (!stillValid || stillValid.role !== 'admin') {
          await db.prepare("UPDATE recovery_mail_queue SET status='failed',locked_until=NULL,token_ciphertext=NULL,token_iv=NULL,token_tag=NULL,last_error='invalidated_before_delivery' WHERE id=? AND status='processing'")
            .run(job.id);
          console.info('[recovery.queue] skipped invalidated job ' + job.id);
          continue;
        }
        const link = job.base_url + '/?reset=' + encodeURIComponent(rawToken);
        const isAdmin = stillValid.role === 'admin';
        const subject = isAdmin ? 'Reset hasła administratora — Głos Uczniów SLO7' : 'Reset PIN-u — Głos Uczniów SLO7';
        const text = isAdmin
          ? 'Otrzymaliśmy prośbę o zmianę hasła administratora Głosu Uczniów SLO7. Ustaw nowe, unikalne hasło (co najmniej 12 znaków) pod tym adresem: ' + link + '\n\nLink wygaśnie za 30 minut. Jeśli nie proszono o reset, zignoruj tę wiadomość.'
          : 'Otrzymaliśmy prośbę o zmianę PIN-u do Głosu Uczniów SLO7. Ustaw nowy PIN (6–12 cyfr) pod tym adresem: ' + link + '\n\nLink wygaśnie za 30 minut. Jeśli nie proszono o reset, zignoruj tę wiadomość.';
        const html = isAdmin
          ? '<p>Otrzymaliśmy prośbę o zmianę hasła administratora Głosu Uczniów SLO7.</p><p><a href="' + link + '">Ustaw nowe hasło</a> (co najmniej 12 znaków).</p><p>Link wygaśnie za 30 minut. Jeśli nie proszono o reset, zignoruj tę wiadomość.</p>'
          : '<p>Otrzymaliśmy prośbę o zmianę PIN-u do Głosu Uczniów SLO7.</p><p><a href="' + link + '">Ustaw nowy PIN</a> (6–12 cyfr).</p><p>Link wygaśnie za 30 minut. Jeśli nie proszono o reset, zignoruj tę wiadomość.</p>';
        const info = await sendMail({ from: mailFrom, to: job.recipient_email, subject, text, html });
        if (!smtpAccepted(info, job.recipient_email)) throw new Error('SMTP_RECIPIENT_NOT_ACCEPTED');
        await db.prepare("UPDATE recovery_mail_queue SET status='sent',sent_at=?,locked_until=NULL,token_ciphertext=NULL,token_iv=NULL,token_tag=NULL,last_error=NULL WHERE id=? AND status='processing'")
          .run(now, job.id);
        console.info('[recovery.queue] sent job ' + job.id);
      } catch (err) {
        const expired = Number(job.expires_at) <= now || (err && err.message === 'RECOVERY_TOKEN_EXPIRED');
        const safeError = classifySmtpError(err);
        const configFailure = isSmtpConfigurationFailure(safeError);
        const terminal = expired || (!configFailure && Number(job.attempts) >= 6);
        const delaySeconds = Math.min(600, 15 * (2 ** Math.max(0, Number(job.attempts) - 1)));
        await db.prepare("UPDATE recovery_mail_queue SET status=?,available_at=?,locked_until=NULL,token_ciphertext=CASE WHEN ? THEN NULL ELSE token_ciphertext END,token_iv=CASE WHEN ? THEN NULL ELSE token_iv END,token_tag=CASE WHEN ? THEN NULL ELSE token_tag END,last_error=? WHERE id=? AND status='processing'")
          .run(terminal ? 'failed' : 'queued', now + delaySeconds, terminal ? 1 : 0, terminal ? 1 : 0, terminal ? 1 : 0, safeError, job.id);
        if (terminal && rawToken) {
          await db.prepare("DELETE FROM recovery_tokens WHERE token_hash=? AND used_at IS NULL").run(sha256(rawToken));
        }
        console.error('[recovery.queue] job ' + job.id + (terminal ? ' failed permanently: ' : ' scheduled for retry: ') + safeError);
      }
    }
  } catch (err) {
    console.error('[recovery.queue] worker error:', err && err.message ? err.message : 'database error');
  } finally {
    recoveryMailWorkerBusy = false;
  }
}


function temporaryPinEncryptionKey() {
  return crypto.createHash('sha256').update('glos-uczniow:temporary-pin-mail:v1:' + APP_SECRET).digest();
}
function encryptTemporaryPin(pin) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', temporaryPinEncryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(pin, 'utf8'), cipher.final()]);
  return {
    pinCiphertext: encrypted.toString('base64url'),
    pinIv: iv.toString('base64url'),
    pinTag: cipher.getAuthTag().toString('base64url'),
  };
}
function decryptTemporaryPin(job) {
  const decipher = crypto.createDecipheriv('aes-256-gcm', temporaryPinEncryptionKey(), Buffer.from(job.pin_iv, 'base64url'));
  decipher.setAuthTag(Buffer.from(job.pin_tag, 'base64url'));
  return Buffer.concat([
    decipher.update(Buffer.from(job.pin_ciphertext, 'base64url')),
    decipher.final(),
  ]).toString('utf8');
}
function generateTemporaryPin() {
  return String(crypto.randomInt(0, 1000000000000)).padStart(12, '0');
}
function smtpAccepted(info, recipient) {
  const target = normEmail(recipient);
  const accepted = Array.isArray(info && info.accepted) ? info.accepted.map(normEmail) : [];
  const rejected = Array.isArray(info && info.rejected) ? info.rejected.map(normEmail) : [];
  return accepted.includes(target) && !rejected.includes(target);
}
async function resolveRecoveryAdminEmail() {
  if (recoveryAdminEmail && validEmail(recoveryAdminEmail)) return recoveryAdminEmail;
  const admins = await db.prepare("SELECT email FROM users WHERE role='admin' AND active=1 AND email IS NOT NULL AND email<>'' ORDER BY id LIMIT 2").all();
  return admins.length === 1 && validEmail(admins[0].email) ? normEmail(admins[0].email) : null;
}
async function claimPinRecoveryMailJob(nowMs = Date.now()) {
  return db.transaction(async () => {
    const sql = db.isPostgres
      ? "SELECT * FROM pin_recovery_mail_queue WHERE expires_at_ms>? AND ((status='queued' AND available_at_ms<=?) OR (status='processing' AND locked_until_ms<=?)) ORDER BY available_at_ms,id LIMIT 1 FOR UPDATE SKIP LOCKED"
      : "SELECT * FROM pin_recovery_mail_queue WHERE expires_at_ms>? AND ((status='queued' AND available_at_ms<=?) OR (status='processing' AND locked_until_ms<=?)) ORDER BY available_at_ms,id LIMIT 1";
    const job = await db.prepare(sql).get(nowMs, nowMs, nowMs);
    if (!job) return null;
    await db.prepare("UPDATE pin_recovery_mail_queue SET status='processing',attempts=attempts+1,locked_until_ms=? WHERE id=?")
      .run(nowMs + 90000, job.id);
    return { ...job, attempts: Number(job.attempts) + 1 };
  }).immediate();
}
async function expireStalePinRecoveryMailJobs(nowMs = Date.now()) {
  const expired = await db.prepare("SELECT id,request_id,user_id,mail_type FROM pin_recovery_mail_queue WHERE status IN ('queued','processing') AND expires_at_ms<=? ORDER BY id LIMIT 200")
    .all(nowMs);
  if (!expired.length) return 0;
  await db.transaction(async () => {
    for (const job of expired) {
      const updated = await db.prepare("UPDATE pin_recovery_mail_queue SET status='failed',pin_ciphertext=NULL,pin_iv=NULL,pin_tag=NULL,pin_hash=NULL,locked_until_ms=NULL,last_error='mail_queue_expired' WHERE id=? AND status IN ('queued','processing') AND expires_at_ms<=?")
        .run(job.id, nowMs);
      if (!updated.changes) continue;
      if (job.mail_type === 'student_temporary_pin') {
        await db.prepare("UPDATE pin_recovery_credentials SET status='failed',updated_at_ms=? WHERE user_id=? AND request_id=? AND status='pending_delivery'")
          .run(nowMs, job.user_id, job.request_id);
        await db.prepare("UPDATE pin_recovery_requests SET status='failed' WHERE id=? AND status='queued'").run(job.request_id);
      } else {
        await db.prepare("UPDATE pin_recovery_requests SET notification_status='failed' WHERE id=?").run(job.request_id);
      }
    }
  }).immediate();
  return expired.length;
}

let pinRecoveryMailWorkerBusy = false;
async function processPinRecoveryMailQueue(sendMail = (message) => sendRecoveryEmail(message)) {
  if (pinRecoveryMailWorkerBusy) return;
  pinRecoveryMailWorkerBusy = true;
  try {
    await expireStalePinRecoveryMailJobs();
    if (!recoveryConfigured()) return;
    const batchSize = Math.max(1, Math.min(10, Number(process.env.PIN_RECOVERY_MAIL_BATCH_SIZE) || 5));
    for (let index = 0; index < batchSize && !shutdownRequested; index += 1) {
      const job = await claimPinRecoveryMailJob();
      if (!job) break;
      const nowMs = Date.now();
      let rawPin = null;
      try {
        if (Number(job.expires_at_ms) <= nowMs) throw new Error('PIN_RECOVERY_MAIL_EXPIRED');
        const request = await db.prepare('SELECT status,notification_status FROM pin_recovery_requests WHERE id=?').get(job.request_id);
        if (!request) throw new Error('PIN_RECOVERY_REQUEST_MISSING');
        let subject, text, html;
        if (job.mail_type === 'student_temporary_pin') {
          const user = await db.prepare("SELECT id,email,active,role FROM users WHERE id=? AND role='student'").get(job.user_id);
          const credential = await db.prepare('SELECT status,request_id FROM pin_recovery_credentials WHERE user_id=?').get(job.user_id);
          if (!user || !user.active || !validEmail(user.email) || normEmail(user.email) !== normEmail(job.recipient_email) ||
              request.status !== 'queued' || !credential || credential.status !== 'pending_delivery' ||
              Number(credential.request_id) !== Number(job.request_id)) {
            throw new Error('PIN_RECOVERY_MAIL_INVALIDATED');
          }
          rawPin = decryptTemporaryPin(job);
          subject = 'Odzyskiwanie dostępu – Głos Uczniów SLO7';
          const appUrl = job.base_url;
          text = 'Twoja prośba o odzyskanie dostępu do Głosu Uczniów SLO7 została zatwierdzona.\n\nTymczasowy PIN: ' + rawPin +
            '\n\nPIN jest ważny dokładnie 72 godziny od chwili potwierdzenia przyjęcia tej wiadomości przez serwer SMTP. Po zalogowaniu aplikacja poprosi Cię o ustawienie nowego, prywatnego PIN-u.\nAdres aplikacji: ' + appUrl +
            '\nNie przekazuj tego PIN-u innym osobom. Jeśli nie zgłaszałeś/zgłaszałaś prośby, skontaktuj się z administratorem szkoły.';
          html = '<p>Twoja prośba o odzyskanie dostępu do Głosu Uczniów SLO7 została zatwierdzona.</p><p><strong>Tymczasowy PIN: ' + rawPin +
            '</strong></p><p>PIN jest ważny dokładnie 72 godziny od chwili potwierdzenia przyjęcia tej wiadomości przez serwer SMTP. Po zalogowaniu aplikacja poprosi Cię o ustawienie nowego, prywatnego PIN-u.</p><p><a href="' + appUrl + '">Otwórz Głos Uczniów SLO7</a></p><p>Nie przekazuj tego PIN-u innym osobom.</p>';
        } else {
          if (['rejected','cancelled'].includes(request.status)) throw new Error('PIN_RECOVERY_NOTICE_INVALIDATED');
          subject = 'Nowe zgłoszenie odzyskiwania PIN-u – Głos Uczniów SLO7';
          text = 'W aplikacji Głos Uczniów SLO7 pojawiło się nowe zgłoszenie odzyskiwania PIN-u. Zaloguj się do panelu administratora, aby zweryfikować zgłoszenie.\n\n' + job.base_url;
          html = '<p>W aplikacji Głos Uczniów SLO7 pojawiło się nowe zgłoszenie odzyskiwania PIN-u.</p><p>Zaloguj się do panelu administratora, aby zweryfikować zgłoszenie.</p><p><a href="' + job.base_url + '">Otwórz aplikację</a></p>';
        }
        const info = await sendMail({ from: mailFrom, to: job.recipient_email, subject, text, html });
        if (!smtpAccepted(info, job.recipient_email)) throw new Error('SMTP_RECIPIENT_NOT_ACCEPTED');
        const sentAtMs = Date.now();
        await db.transaction(async () => {
          const claimed = await db.prepare("UPDATE pin_recovery_mail_queue SET status='sent',sent_at_ms=?,locked_until_ms=NULL,pin_ciphertext=NULL,pin_iv=NULL,pin_tag=NULL,pin_hash=NULL,last_error=NULL WHERE id=? AND status='processing' RETURNING id")
            .get(sentAtMs, job.id);
          if (!claimed) return;
          if (job.mail_type === 'student_temporary_pin') {
            const credential = await db.prepare("SELECT request_id FROM pin_recovery_credentials WHERE user_id=? AND status='pending_delivery'").get(job.user_id);
            const currentUser = await db.prepare("SELECT email,active FROM users WHERE id=? AND role='student'").get(job.user_id);
            if (!credential || Number(credential.request_id) !== Number(job.request_id) ||
                !currentUser || !currentUser.active || normEmail(currentUser.email) !== normEmail(job.recipient_email)) {
              await db.prepare("UPDATE pin_recovery_mail_queue SET status='cancelled',last_error='invalidated_after_smtp_acceptance' WHERE id=?").run(job.id);
              return;
            }
            const expiresAtMs = sentAtMs + 72 * 60 * 60 * 1000;
            await db.prepare('UPDATE users SET pin_hash=?,failed_attempts=0,locked_until=NULL WHERE id=?')
              .run(job.pin_hash, job.user_id);
            await db.prepare("UPDATE pin_recovery_credentials SET status='active',prior_pin_was_temporary=1,sent_at_ms=?,expires_at_ms=?,updated_at_ms=? WHERE user_id=? AND request_id=?")
              .run(sentAtMs, expiresAtMs, sentAtMs, job.user_id, job.request_id);
            await db.prepare("UPDATE pin_recovery_requests SET status='sent' WHERE id=? AND status='queued'").run(job.request_id);
            await db.prepare('DELETE FROM sessions WHERE user_id=?').run(job.user_id);
            await logAudit(job.user_id, 'temporary_pin_issued', 'student_account', job.user_id, {
              recoveryRequestId: Number(job.request_id),
              expiresAtMs,
              delivery: 'smtp_accepted',
            });
          } else {
            await db.prepare("UPDATE pin_recovery_requests SET notification_status='sent' WHERE id=?").run(job.request_id);
          }
        }).immediate();
        console.info('[pin-recovery.queue] SMTP accepted job ' + job.id + ' (' + job.mail_type + ').');
      } catch (err) {
        const safeError = classifySmtpError(err);
        // SMTP auth/connection failures are configuration problems: keep retrying (capped backoff)
        // until the job expires instead of burning the 6 delivery attempts within minutes.
        const configFailure = isSmtpConfigurationFailure(safeError);
        const terminal = (!configFailure && Number(job.attempts) >= 6) || Number(job.expires_at_ms) <= nowMs ||
          ['PIN_RECOVERY_MAIL_INVALIDATED', 'PIN_RECOVERY_REQUEST_MISSING', 'PIN_RECOVERY_NOTICE_INVALIDATED', 'PIN_RECOVERY_MAIL_EXPIRED'].includes(safeError);
        const delayMs = Math.min(600000, 15000 * (2 ** Math.max(0, Number(job.attempts) - 1)));
        await db.transaction(async () => {
          await db.prepare("UPDATE pin_recovery_mail_queue SET status=?,available_at_ms=?,locked_until_ms=NULL,pin_ciphertext=CASE WHEN ? THEN NULL ELSE pin_ciphertext END,pin_iv=CASE WHEN ? THEN NULL ELSE pin_iv END,pin_tag=CASE WHEN ? THEN NULL ELSE pin_tag END,pin_hash=CASE WHEN ? THEN NULL ELSE pin_hash END,last_error=? WHERE id=? AND status='processing'")
            .run(terminal ? 'failed' : 'queued', nowMs + delayMs, terminal ? 1 : 0, terminal ? 1 : 0, terminal ? 1 : 0, terminal ? 1 : 0, safeError, job.id);
          if (terminal && job.mail_type === 'student_temporary_pin') {
            await db.prepare("UPDATE pin_recovery_credentials SET status='failed',updated_at_ms=? WHERE user_id=? AND request_id=? AND status='pending_delivery'")
              .run(nowMs, job.user_id, job.request_id);
            await db.prepare("UPDATE pin_recovery_requests SET status='failed' WHERE id=? AND status='queued'").run(job.request_id);
          } else if (terminal) {
            await db.prepare("UPDATE pin_recovery_requests SET notification_status='failed' WHERE id=?").run(job.request_id);
          }
        }).immediate();
        console.error('[pin-recovery.queue] job ' + job.id + (terminal ? ' permanently failed: ' : ' retry scheduled: ') + safeError);
      } finally {
        rawPin = null;
      }
    }
  } catch (err) {
    console.error('[pin-recovery.queue] worker error:', err && err.message ? String(err.message).slice(0, 100) : 'database error');
  } finally {
    pinRecoveryMailWorkerBusy = false;
  }
}

async function logAudit(userId, action, entityType, entityId, details = {}) {
  await db.prepare('INSERT INTO audit_log(user_id,action,entity_type,entity_id,details_json) VALUES(?,?,?,?,?)').run(userId || null, action, entityType, entityId || null, JSON.stringify(details));
}

async function createAuthenticatedSession(user, rememberMe = false, sessionOptions = {}, legacyMustChangePin = false) {
  const { effectiveRole = user.role, ...auditDetails } = sessionOptions;
  const mustChangePin = legacyMustChangePin === true;
  // Only ordinary students may use a persistent session; temporary PIN and council sessions are short-lived.
  const persistent = !mustChangePin && effectiveRole === 'student' && rememberMe === true;
  const ttlMs = persistent ? REMEMBER_SESSION_MS : SESSION_MS;
  const token = crypto.randomBytes(32).toString('hex');
  const now = Math.floor(Date.now() / 1000);
  await db.prepare('INSERT INTO sessions(token_hash,user_id,expires_at,must_change_pin) VALUES(?,?,?,?)')
    .run(sha256(token), user.id, now + Math.floor(ttlMs / 1000), mustChangePin ? 1 : 0);
  await logAudit(user.id, mustChangePin ? 'temporary_pin_login' : 'login', 'account', user.id, {
    role: effectiveRole,
    rememberMe: persistent,
    mustChangePin: Boolean(mustChangePin),
    ...auditDetails,
  });
  return { token, ttlMs, rememberMe: persistent };
}

async function cancelPendingPinResetMessages(userId, reason) {
  await db.prepare("UPDATE recovery_mail_queue SET status='failed',token_ciphertext=NULL,token_iv=NULL,token_tag=NULL,locked_until=NULL,last_error=? WHERE user_id=? AND purpose='pin_reset' AND status IN ('queued','processing')")
    .run(reason, userId);
}
async function addPoints(userId, action, points) {
  if (points > 0) await db.prepare('INSERT INTO points_log(user_id,action,points) VALUES(?,?,?)').run(userId, action, points);
}
async function getPoints(userId) { return Number((await db.prepare('SELECT COALESCE(SUM(points),0) AS n FROM points_log WHERE user_id=?').get(userId)).n || 0); }
async function getClassRanking() {
  // Quote camelCase aliases so PostgreSQL preserves the property names used by the frontend.
  const rows = await db.prepare(`SELECT u.class_name AS "className", COUNT(DISTINCT u.id) AS "studentCount",
    COALESCE(SUM(p.points),0) AS points FROM users u LEFT JOIN points_log p ON p.user_id=u.id
    WHERE u.role='student' AND u.active=1 AND u.class_name IS NOT NULL AND u.class_name!=''
    GROUP BY u.class_name ORDER BY points DESC, u.class_name ASC`).all();
  return rows.map(r => ({ className: r.className, studentCount: Number(r.studentCount), points: Number(r.points) }));
}
async function listSurveyAnswers(surveyId, questions, includeIdentity = false) {
  const rows = includeIdentity
    ? await db.prepare(`SELECT v.*, u.display_name AS displayName, u.class_name AS className
        FROM survey_votes v LEFT JOIN users u ON u.id=v.user_id WHERE v.survey_id=? ORDER BY v.created_at DESC`).all(surveyId)
    : await db.prepare('SELECT answers_json FROM survey_votes WHERE survey_id=? ORDER BY created_at DESC').all(surveyId);
  const totals = {};
  const classVotes = {};
  const voters = [];
  const answerSets = [];
  for (const row of rows) {
    const answers = jparse(row.answers_json, []);
    answerSets.push({ row, answers });
    const first = questions[0];
    const firstAnswer = answers.find(a => String(a.questionId) === String(first?.id))?.answer;
    if (firstAnswer) totals[firstAnswer] = (totals[firstAnswer] || 0) + 1;
    if (row.user_id && row.displayName) {
      voters.push({ name: row.displayName, class: row.className || '—' });
      if (row.className) classVotes[row.className] = (classVotes[row.className] || 0) + 1;
    }
  }
  return { totals, classVotes, voters, total: rows.length, rows: answerSets };
}
async function surveyForClient(survey, userId, viewerRole) {
  const admin = viewerRole === 'admin';
  const council = viewerRole === 'council';
  const questions = jparse(survey.questions_json, []);
  const aggregate = await listSurveyAnswers(survey.id, questions, admin);
  const aggregateAvailable = !council || aggregate.total >= 5;
  // Do not expose response aggregates to council when any free-text question can identify a respondent.
  const hasFreeTextQuestion = questions.some(question => question.type === 'text');
  const councilAggregateAvailable = aggregateAvailable && !(council && hasFreeTextQuestion);
  const voted = !!await db.prepare('SELECT 1 FROM survey_vote_marks WHERE survey_id=? AND user_id=?').get(survey.id, userId);
  return {
    id: survey.id, title: survey.title, desc: survey.description, type: survey.anonymous ? 'OGRANICZONE POWIĄZANIE' : 'ZWYKŁA',
    anonymous: !!survey.anonymous, points: survey.anonymous ? 0 : survey.points, questions: questions.length, questionSet: questions,
    status: survey.status === 'active' ? 'Aktywna' : 'Zamknięta', done: voted,
    votes: councilAggregateAvailable ? aggregate.totals : {},
    classVotes: (!admin || survey.anonymous) ? {} : aggregate.classVotes,
    voters: (!admin || survey.anonymous) ? [] : aggregate.voters,
    voteCount: councilAggregateAvailable ? aggregate.total : 0, archived: Number(survey.archived) === 1,
  };
}
async function buildFeedbackResults(form) {
  const questions = jparse(form.questions_json, []);
  const rows = await db.prepare(`SELECT r.*, u.display_name AS displayName, u.class_name AS className
    FROM feedback_responses r LEFT JOIN users u ON u.id=r.user_id WHERE r.form_id=? ORDER BY r.created_at DESC`).all(form.id);
  const answers = {}, classBreakdown = {};
  let totalRating = 0, ratingCount = 0;
  for (const q of questions) answers[q.label] = [];
  for (const row of rows) {
    const responseAnswers = jparse(row.answers_json, []);
    if (row.rating) { totalRating += row.rating; ratingCount++; }
    if (!form.anonymous && row.className) classBreakdown[row.className] = (classBreakdown[row.className] || 0) + 1;
    responseAnswers.forEach(a => {
      const q = questions.find(item => String(item.id) === String(a.questionId));
      if (q && a.answer && q.type === 'text') answers[q.label].push(String(a.answer));
    });
  }
  return { responses: rows.length, avg: ratingCount ? Math.round(totalRating / ratingCount * 10) / 10 : 0, classBreakdown: form.anonymous ? {} : classBreakdown, answers, responseRows: form.anonymous ? [] : rows.map(row => ({ name: row.displayName, class: row.className, rating: row.rating, createdAt: row.created_at })) };
}
async function buildCouncilFeedbackSummary(form) {
  const aggregate = await db.prepare('SELECT COUNT(*) AS responses, COUNT(rating) AS ratings, AVG(rating) AS avg FROM feedback_responses WHERE form_id=?').get(form.id);
  const count = Number(aggregate.responses || 0);
  const ratings = Number(aggregate.ratings || 0);
  // Suppress small groups and never return answer text, respondent rows, or class data to council members.
  return {
    responses: count >= 5 ? count : 0,
    avg: count >= 5 && ratings >= 5 && aggregate.avg != null ? Math.round(Number(aggregate.avg) * 10) / 10 : 0,
    classBreakdown: {},
    answers: {},
    responseRows: [],
  };
}
async function feedbackForClient(form, userId, viewerRole) {
  const admin = viewerRole === 'admin';
  const council = viewerRole === 'council';
  const questions = jparse(form.questions_json, []);
  const done = !!await db.prepare('SELECT 1 FROM feedback_submission_marks WHERE form_id=? AND user_id=?').get(form.id, userId);
  const studentResults = async () => ({ responses: Number((await db.prepare('SELECT COUNT(*) AS n FROM feedback_responses WHERE form_id=?').get(form.id)).n), avg: 0, classBreakdown: {}, answers: {} });
  const results = admin ? await buildFeedbackResults(form) : council ? await buildCouncilFeedbackSummary(form) : await studentResults();
  return { id: form.id, title: form.title, description: form.description, event: form.related_event || 'Ogólna', relatedEvent: form.related_event,
    category: form.category, short: !!form.is_short, status: form.status === 'active' ? 'Aktywna' : 'Zamknięta', points: form.anonymous ? 0 : form.points, archived: Number(form.archived) === 1,
    anonymous: !!form.anonymous, questions, done, results };
}
async function eventForClient(event, userId, viewerRole) {
  const admin = viewerRole === 'admin';
  const council = viewerRole === 'council';
  // Read registration identities only for the administrator; council receives aggregate counts only.
  const registrations = admin ? await db.prepare(`SELECT r.id, u.display_name AS name, u.class_name AS class, r.created_at
    FROM event_registrations r JOIN users u ON u.id=r.user_id WHERE r.event_id=? ORDER BY r.created_at ASC`).all(event.id) : [];
  const joined = !!await db.prepare('SELECT 1 FROM event_registrations WHERE event_id=? AND user_id=?').get(event.id, userId);
  const rawRegistrationCount = Number((await db.prepare('SELECT COUNT(*) AS n FROM event_registrations WHERE event_id=?').get(event.id)).n);
  const registrationCount = council && rawRegistrationCount < 5 ? 0 : rawRegistrationCount;
  const feedbackAgg = await db.prepare('SELECT COUNT(*) AS count, AVG(rating) AS avg FROM event_feedback WHERE event_id=?').get(event.id);
  const feedbackCount = Number(feedbackAgg.count || 0);
  const feedback = event.feedback_enabled ? {
    avg: (!council || feedbackCount >= 5) && feedbackCount ? Math.round(Number(feedbackAgg.avg) * 10) / 10 : 0,
    count: council && feedbackCount < 5 ? 0 : feedbackCount,
  } : null;
  return { id: event.id, title: event.title, date: event.date, time: event.time, place: event.place, desc: event.description,
    capacity: event.capacity, joined, status: event.status === 'open' ? 'Otwarte' : 'Zamknięte', archived: Number(event.archived) === 1, feedback,
    registrationCount, registrations: admin ? registrations.map(r => ({ name: r.name, class: r.class })) : [] };
}
async function buildWorkspace(user) {
  const admin = user.role === 'admin';
  const council = user.role === 'council';
  const surveysRows = await db.prepare(`SELECT * FROM surveys ${admin ? '' : council ? 'WHERE archived=0' : "WHERE status='active' AND archived=0"} ORDER BY created_at DESC`).all();
  const eventRows = admin
    ? await db.prepare('SELECT * FROM events ORDER BY created_at DESC').all()
    : council
      ? await db.prepare('SELECT * FROM events WHERE archived=0 ORDER BY created_at DESC').all()
      : await db.prepare("SELECT * FROM events WHERE archived=0 AND (status='open' OR id IN (SELECT event_id FROM event_registrations WHERE user_id=?)) ORDER BY created_at DESC").all(user.id);
  const feedbackRows = await db.prepare(`SELECT * FROM feedback_forms ${admin ? '' : council ? 'WHERE archived=0' : "WHERE status='active' AND archived=0"} ORDER BY created_at DESC`).all();
  const ideasRows = await db.prepare(`SELECT i.*, COUNT(s.user_id) AS support FROM ideas i LEFT JOIN idea_supports s ON s.idea_id=i.id ${admin ? '' : 'WHERE i.archived=0'} GROUP BY i.id ORDER BY i.created_at DESC`).all();
  const impactsRows = await db.prepare(`SELECT * FROM impacts ${admin ? '' : 'WHERE archived=0'} ORDER BY created_at DESC`).all();
  const votedIds = (await db.prepare('SELECT survey_id FROM survey_vote_marks WHERE user_id=?').all(user.id)).map(x => x.survey_id);
  const supportedIds = (await db.prepare('SELECT idea_id FROM idea_supports WHERE user_id=?').all(user.id)).map(x => x.idea_id);
  const submittedIds = (await db.prepare('SELECT form_id FROM feedback_submission_marks WHERE user_id=?').all(user.id)).map(x => x.form_id);
  const myIdeaIds = (await db.prepare('SELECT id FROM ideas WHERE user_id=?').all(user.id)).map(x => x.id);
  const myEventIds = (await db.prepare('SELECT event_id FROM event_registrations WHERE user_id=?').all(user.id)).map(x => x.event_id);
  const events = await Promise.all(eventRows.map(e => eventForClient(e, user.id, user.role)));
  const surveys = await Promise.all(surveysRows.map(s => surveyForClient(s, user.id, user.role)));
  const feedbackForms = await Promise.all(feedbackRows.map(f => feedbackForClient(f, user.id, user.role)));
  // Public workspace data must not expose stable author IDs. The UI only needs
  // the per-viewer "own" flag; compare as strings for SQLite/PostgreSQL BIGINT parity.
  const ideas = ideasRows.map((i) => ({
    id: i.id,
    title: i.title,
    desc: i.description,
    cat: i.category,
    support: i.support,
    status: i.status,
    msg: i.council_reply,
    own: String(i.user_id) === String(user.id),
    archived: Number(i.archived) === 1,
  }));
  const impact = impactsRows.map(i => ({ id: i.id, title: i.title, status: i.status, text: i.description, createdAt: i.created_at, archived: Number(i.archived) === 1 }));
  const registrations = admin ? await db.prepare(`SELECT r.id,r.event_id AS eventId,r.user_id AS userId,e.title AS eventTitle,u.display_name AS name,u.class_name AS class,r.created_at AS createdAt FROM event_registrations r JOIN events e ON e.id=r.event_id JOIN users u ON u.id=r.user_id ORDER BY r.created_at DESC`).all() : [];
  const students = admin ? await db.prepare(`SELECT u.id,u.display_name AS name,u.class_name AS class,u.email AS email,u.login_code AS loginCode,u.active,
      COALESCE((SELECT SUM(points) FROM points_log p WHERE p.user_id=u.id),0) AS points,
      (SELECT COUNT(*) FROM survey_vote_marks m JOIN surveys s ON s.id=m.survey_id WHERE m.user_id=u.id) AS surveys,
      (SELECT COUNT(*) FROM event_registrations er WHERE er.user_id=u.id) AS registrations,
      (SELECT COUNT(*) FROM feedback_submission_marks fm WHERE fm.user_id=u.id) AS feedbacks,
      u.registration_completed_at AS registrationCompletedAt,
      COALESCE((SELECT cm.active FROM council_memberships cm WHERE cm.user_id=u.id),0) AS "councilMember"
      FROM users u WHERE u.role='student' ORDER BY u.class_name,u.display_name`).all() : [];
  const pointLog = admin ? await db.prepare('SELECT p.*,u.display_name AS name,u.class_name AS class FROM points_log p JOIN users u ON u.id=p.user_id ORDER BY p.created_at DESC LIMIT 200').all() : await db.prepare('SELECT * FROM points_log WHERE user_id=? ORDER BY created_at DESC').all(user.id);
  const audit = admin ? await db.prepare('SELECT a.id,a.user_id,a.action,a.entity_type,a.entity_id,a.created_at,u.display_name AS name FROM audit_log a LEFT JOIN users u ON u.id=a.user_id ORDER BY a.created_at DESC LIMIT 100').all() : [];
  return {
    user: { id: user.id, name: user.display_name, class: user.class_name || null, role: user.role, loginCode: admin ? user.login_code : null, points: await getPoints(user.id), permissions: permissionsForRole(user.role) },
    surveys, events, feedbackForms, ideas, impact, students, registrations, pointLog,
    classRanking: council ? [] : await getClassRanking(), audit,
    votedSurveyIds: votedIds, supportedIdeaIds: supportedIds, submittedFeedbackIds: submittedIds, myIdeaIds, myEventIds,
  };
}

app.post('/api/login', loginLimiter, sameOrigin, async (req, res) => {
  const roleIn = req.body?.role === 'admin' ? 'admin' : req.body?.role === 'student' ? 'student' : null;
  const adminPassword = roleIn === 'admin' ? String(req.body?.password ?? req.body?.pin ?? '').trim() : '';
  const studentPin = roleIn === 'student' ? String(req.body?.pin || '').trim() : '';
  const adminEmail = roleIn === 'admin' ? normEmail(req.body?.email) : '';
  // Students may use their school-issued code or the recovery e-mail linked during activation.
  // Keep accepting the legacy "code" property for older clients while the current UI sends "identifier".
  const studentIdentifier = roleIn === 'student'
    ? String(req.body?.identifier ?? req.body?.email ?? req.body?.code ?? '').trim()
    : '';
  const studentUsesEmail = roleIn === 'student' && studentIdentifier.includes('@');
  const studentEmail = studentUsesEmail ? normEmail(studentIdentifier) : '';
  const studentCode = roleIn === 'student' && !studentUsesEmail ? normCode(studentIdentifier) : '';
  const loginFailureMessage = roleIn === 'admin' ? 'Nieprawidłowy e-mail lub hasło.' : 'Nieprawidłowy identyfikator lub PIN.';
  const suppliedCredential = roleIn === 'admin' ? adminPassword : studentPin;

  if (!roleIn) return res.status(400).json({ message: 'Wybierz prawidłowy typ konta.' });
  if (roleIn === 'admin' && (!validEmail(adminEmail) || adminPassword.length < 6 || adminPassword.length > 128)) {
    return res.status(400).json({ message: 'Wpisz prawidłowy e-mail administratora i hasło.' });
  }
  if (roleIn === 'student' && (!/^\d{6,12}$/.test(studentPin) ||
      (studentUsesEmail ? !validEmail(studentEmail) : (studentCode.length < 3 || studentCode.length > 48)))) {
    return res.status(400).json({ message: 'Wpisz prawidłowy kod ucznia lub adres e-mail i PIN (6–12 cyfr).' });
  }
  // E-mail sign-in is allowed only for an activated student account. If a shared address
  // matches multiple student accounts, fail closed; the student can still use their unique code.
  let user = null;
  if (roleIn === 'admin') {
    user = await db.prepare("SELECT * FROM users WHERE role='admin' AND active=1 AND lower(email)=?").get(adminEmail);
  } else if (studentUsesEmail) {
    const matches = await db.prepare("SELECT * FROM users WHERE role='student' AND active=1 AND registration_completed_at IS NOT NULL AND lower(email)=? ORDER BY id LIMIT 2").all(studentEmail);
    if (matches.length > 1) {
      console.warn('[auth.login] rejected: ambiguous_student_email');
      await compareCredential(suppliedCredential, DUMMY_CREDENTIAL_HASH);
      return res.status(401).json({ message: loginFailureMessage });
    }
    user = matches[0] || null;
  } else {
    user = await db.prepare("SELECT * FROM users WHERE role='student' AND active=1 AND login_code=?").get(studentCode);
  }
  const now = Math.floor(Date.now() / 1000);
  // Log only coarse failure reasons. Never write credentials or identifiers to logs.
  if (!user) {
    console.warn('[auth.login] rejected: account_not_found');
    await compareCredential(suppliedCredential, DUMMY_CREDENTIAL_HASH);
    return res.status(401).json({ message: loginFailureMessage });
  }
  if (!user.active) {
    console.warn('[auth.login] rejected: account_inactive');
    await compareCredential(suppliedCredential, DUMMY_CREDENTIAL_HASH);
    return res.status(401).json({ message: loginFailureMessage });
  }
  if (user.role !== roleIn) {
    console.warn('[auth.login] rejected: wrong_account_type');
    await compareCredential(suppliedCredential, DUMMY_CREDENTIAL_HASH);
    return res.status(401).json({ message: loginFailureMessage });
  }
  if (user.locked_until && user.locked_until > now) {
    console.warn('[auth.login] rejected: account_locked');
    await compareCredential(suppliedCredential, DUMMY_CREDENTIAL_HASH);
    return res.status(401).json({ message: loginFailureMessage });
  }
  if (user.role === 'student' && !user.registration_completed_at) {
    console.warn('[auth.login] rejected: account_not_activated');
    await compareCredential(suppliedCredential, DUMMY_CREDENTIAL_HASH);
    return res.status(401).json({ message: loginFailureMessage });
  }
  if (!(await compareCredential(suppliedCredential, user.pin_hash))) {
    console.warn(roleIn === 'admin' ? '[auth.login] rejected: invalid_password' : '[auth.login] rejected: invalid_pin');
    // Increment atomically: concurrent failed logins must not overwrite each other's counter.
    const failedLogin = await db.prepare(
      'UPDATE users SET failed_attempts=failed_attempts+1, locked_until=CASE WHEN failed_attempts+1>=5 THEN CAST(? AS INTEGER) ELSE NULL END WHERE id=? RETURNING failed_attempts'
    ).get(now + 15 * 60, user.id);
    const attempts = Number(failedLogin?.failed_attempts || 1);
    if (attempts >= 5) console.warn('[auth.login] rejected: account_lockout_threshold');
    // Keep the external response identical for unknown, invalid, locked and not-yet-activated accounts.
    return res.status(401).json({ message: loginFailureMessage });
  }
  let temporaryPinLogin = false;
  if (roleIn === 'student') {
    const temporary = await db.prepare('SELECT status,prior_pin_was_temporary,expires_at_ms,login_used_at_ms,sent_at_ms FROM pin_recovery_credentials WHERE user_id=?').get(user.id);
    if (temporary) {
      const nowMs = Date.now();
      if (temporary.status === 'active') {
        if (!temporary.expires_at_ms || Number(temporary.expires_at_ms) <= nowMs) {
          await db.prepare("UPDATE pin_recovery_credentials SET status='expired',updated_at_ms=? WHERE user_id=? AND status='active'").run(nowMs, user.id);
          await db.prepare('DELETE FROM sessions WHERE user_id=?').run(user.id);
          console.warn('[auth.login] rejected: temporary_pin_expired');
          return res.status(401).json({ message: loginFailureMessage });
        }
        if (temporary.login_used_at_ms != null) {
          console.warn('[auth.login] rejected: temporary_pin_already_used');
          return res.status(401).json({ message: loginFailureMessage });
        }
        temporaryPinLogin = true;
      } else if (temporary.status === 'pending_delivery' && Number(temporary.prior_pin_was_temporary) === 1) {
        console.warn('[auth.login] rejected: previous_temporary_pin_superseded');
        return res.status(401).json({ message: loginFailureMessage });
      } else if (temporary.status === 'expired' || temporary.status === 'superseded' ||
          ((temporary.status === 'cancelled' || temporary.status === 'failed') &&
            (Number(temporary.prior_pin_was_temporary) === 1 || temporary.sent_at_ms != null))) {
        console.warn('[auth.login] rejected: temporary_pin_invalidated');
        return res.status(401).json({ message: loginFailureMessage });
      }
    }
  }
  await db.prepare('UPDATE users SET failed_attempts=0,locked_until=NULL WHERE id=?').run(user.id);

  if (roleIn === 'admin') {
    // Remove any pending or previously enrolled authenticator material so it cannot interrupt login.
    await db.transaction(async () => {
      await db.prepare('DELETE FROM admin_mfa_challenges WHERE user_id=?').run(user.id);
      await db.prepare('DELETE FROM admin_mfa_recovery_codes WHERE user_id=?').run(user.id);
      await db.prepare('DELETE FROM admin_mfa WHERE user_id=?').run(user.id);
    }).immediate();
  }

  let effectiveRole = user.role;
  if (!temporaryPinLogin && roleIn === 'student') {
    const councilMembership = await db.prepare('SELECT active FROM council_memberships WHERE user_id=?').get(user.id);
    if (Number(councilMembership?.active) === 1) effectiveRole = 'council';
  }

  let session;
  if (temporaryPinLogin) {
    // Consume a temporary PIN in the same transaction that creates its single restricted session.
    // Row locking plus the conditional update prevents parallel logins from reusing the PIN.
    const claimedSession = await db.transaction(async () => {
      const lockSql = db.isPostgres
        ? 'SELECT status,expires_at_ms,login_used_at_ms FROM pin_recovery_credentials WHERE user_id=? FOR UPDATE'
        : 'SELECT status,expires_at_ms,login_used_at_ms FROM pin_recovery_credentials WHERE user_id=?';
      const recovery = await db.prepare(lockSql).get(user.id);
      const nowMs = Date.now();
      if (!recovery || recovery.status !== 'active' || recovery.login_used_at_ms != null || !recovery.expires_at_ms || Number(recovery.expires_at_ms) <= nowMs) return null;
      const claimed = await db.prepare("UPDATE pin_recovery_credentials SET login_used_at_ms=?,updated_at_ms=? WHERE user_id=? AND status='active' AND login_used_at_ms IS NULL AND expires_at_ms>?")
        .run(nowMs, nowMs, user.id, nowMs);
      if (!claimed.changes) return null;
      return createAuthenticatedSession(user, false, { effectiveRole }, true);
    }).immediate();
    if (!claimedSession) {
      console.warn('[auth.login] rejected: temporary_pin_already_used_or_expired');
      return res.status(401).json({ message: loginFailureMessage });
    }
    session = claimedSession;
  } else {
    session = await createAuthenticatedSession(user, req.body?.rememberMe === true, { effectiveRole }, false);
  }
  setCookie(res, session.token, session.rememberMe, session.ttlMs);
  res.json({
    user: { id: user.id, name: user.display_name, role: effectiveRole, class: user.class_name, loginCode: effectiveRole === 'admin' ? user.login_code : null, permissions: permissionsForRole(effectiveRole) },
    rememberMe: session.rememberMe,
    mustChangePin: temporaryPinLogin,
  });
});

// Students activate an account once with the school-issued code, then set their own PIN and recovery e-mail.
app.post('/api/register-student', registrationLimiter, sameOrigin, async (req, res) => {
  const code = normCode(req.body?.code);
  const pin = String(req.body?.pin || '').trim();
  const email = normEmail(req.body?.email);
  const emailConfirm = normEmail(req.body?.emailConfirm);
  if (code.length < 6 || code.length > 48 || !/^[A-Z0-9-]+$/.test(code)) return res.status(400).json({ message: GENERIC_REGISTRATION_ERROR });
  if (!/^\d{6,12}$/.test(pin)) return res.status(400).json({ message: 'Utwórz PIN składający się z 6–12 cyfr.' });
  if (!validEmail(email) || email !== emailConfirm) return res.status(400).json({ message: 'Wpisz prawidłowy e-mail dwukrotnie i sprawdź, czy oba adresy są identyczne.' });
  const user = await db.prepare("SELECT * FROM users WHERE login_code=? AND role='student' AND active=1 AND registration_completed_at IS NULL").get(code);
  if (!user) return res.status(400).json({ message: GENERIC_REGISTRATION_ERROR });
  const now = Math.floor(Date.now() / 1000);
  const pinHash = await hashCredential(pin, 12);
  let result;
  try {
    result = await db.transaction(async () => {
      // Atomically claim the invitation: only one concurrent activation can update this row.
      const claimed = await db.prepare("UPDATE users SET pin_hash=?,email=?,registration_completed_at=?,failed_attempts=0,locked_until=NULL WHERE id=? AND role='student' AND active=1 AND registration_completed_at IS NULL RETURNING id").get(pinHash, email, now, user.id);
      if (!claimed) throw new Error('ACCOUNT_ALREADY_REGISTERED');
      await db.prepare('DELETE FROM sessions WHERE user_id=?').run(user.id);
      await logAudit(user.id, 'self_registered', 'student_account', user.id);
      return true;
    }).immediate();
  } catch (err) {
    if (err && err.message === 'ACCOUNT_ALREADY_REGISTERED') {
      return res.status(400).json({ message: GENERIC_REGISTRATION_ERROR });
    }
    throw err;
  }
  if (!result) return res.status(400).json({ message: GENERIC_REGISTRATION_ERROR });
  res.status(201).json({ ok: true, message: 'Konto aktywowano. Zaloguj się kodem ucznia i nowym PIN-em.' });
});
app.post('/api/logout', auth, sameOrigin, writeLimiter, async (req, res) => { await db.prepare('DELETE FROM sessions WHERE token_hash=?').run(req.sessionHash); clearCookie(res); res.json({ ok: true }); });
app.get('/api/state', auth, async (req, res) => res.json(await buildWorkspace(req.user)));
app.get('/api/health', async (_req, res) => {
  try {
    await db.healthCheck();
    return res.json({
      ok: true,
      app: 'Głos Uczniów SLO7',
      database: 'ok',
      recoveryEmailConfigured: recoveryConfigured(),
    });
  } catch (_) {
    return res.status(503).json({ ok: false, app: 'Głos Uczniów SLO7', database: 'unavailable' });
  }
});

// Password/PIN reset uses a single-use, time-limited token. The token itself is only emailed;
// only its SHA-256 hash is stored in the database. No account data is disclosed in responses.
app.post('/api/recovery/forgot-pin', recoveryRequestLimiter, sameOrigin, async (req, res) => {
  if (!recoveryConfigured()) return res.status(503).json({ message: 'Odzyskiwanie przez e-mail nie jest jeszcze skonfigurowane. Skontaktuj się z administratorem platformy.' });
  const roleIn = req.body?.role === 'admin' ? 'admin' : 'student';
  // Student PIN recovery is exclusively manual; only administrator password reset keeps the e-mail link.
  if (roleIn !== 'admin') return res.status(200).json({ ok: true, message: PIN_RECOVERY_GENERIC_MESSAGE });
  const email = normEmail(req.body?.email);
  let user = null;
  if (roleIn === 'admin') {
    if (validEmail(email)) {
      user = await db.prepare("SELECT * FROM users WHERE role='admin' AND lower(email)=? AND active=1").get(email);
    }
  } else if (validEmail(email)) {
    // A recovery email must identify exactly one activated student account.
    // Shared addresses fail closed; the generic response below avoids account enumeration.
    const matches = await db.prepare(
      "SELECT * FROM users WHERE role='student' AND lower(email)=? AND active=1 AND registration_completed_at IS NOT NULL ORDER BY id LIMIT 2"
    ).all(email);
    if (matches.length === 1) {
      user = matches[0];
    } else if (matches.length > 1) {
      console.warn('[recovery.pin] rejected: ambiguous_student_email');
    }
  }
  if (user) {
    const now = Math.floor(Date.now() / 1000);
    if (await reserveRecoveryEmail(user.id, 'pin_reset', now)) {
      const token = crypto.randomBytes(32).toString('base64url');
      const encrypted = encryptRecoveryToken(token);
      const baseUrl = configuredOrigin || (req.protocol + '://' + req.get('host'));
      const expiresAt = now + 30 * 60;
      await db.transaction(async () => {
        // A newer request invalidates any older, not-yet-delivered link for this account.
        await db.prepare("UPDATE recovery_mail_queue SET status='failed',token_ciphertext=NULL,token_iv=NULL,token_tag=NULL,locked_until=NULL,last_error='superseded' WHERE user_id=? AND purpose='pin_reset' AND status IN ('queued','processing')").run(user.id);
        await db.prepare("DELETE FROM recovery_tokens WHERE user_id=? AND purpose='pin_reset'").run(user.id);
        await db.prepare("INSERT INTO recovery_tokens(token_hash,user_id,purpose,expires_at) VALUES(?,?,'pin_reset',?)").run(sha256(token), user.id, expiresAt);
        await db.prepare("INSERT INTO recovery_mail_queue(user_id,recipient_email,base_url,purpose,token_ciphertext,token_iv,token_tag,available_at,expires_at) VALUES(?,?,?,'pin_reset',?,?,?,?,?)")
          .run(user.id, user.email, baseUrl, encrypted.tokenCiphertext, encrypted.tokenIv, encrypted.tokenTag, now, expiresAt);
      }).immediate();
    }
  }
  res.json({ ok: true, message: GENERIC_CREDENTIAL_RECOVERY });
});

app.post('/api/recovery/forgot-student-code', recoveryLimiter, sameOrigin, async (req, res) => {
  if (!recoveryConfigured()) return res.status(503).json({ message: 'Odzyskiwanie przez e-mail nie jest jeszcze skonfigurowane. Skontaktuj się z administratorem platformy.' });
  const firstName = bodyText(req.body?.firstName, 60), lastName = bodyText(req.body?.lastName, 80);
  const cls = normClass(bodyText(req.body?.className, 12)), email = normEmail(req.body?.email);
  if (!firstName || !lastName || !cls || !validEmail(email)) return res.status(400).json({ message: 'Uzupełnij imię, nazwisko, klasę i prawidłowy adres e-mail.' });
  const candidates = await db.prepare("SELECT * FROM users WHERE role='student' AND active=1 AND registration_completed_at IS NOT NULL AND lower(email)=? AND upper(replace(class_name,' ',''))=?").all(email, cls);
  const wantedName = normIdentity(`${firstName} ${lastName}`);
  const matches = candidates.filter((candidate) => normIdentity(candidate.display_name) === wantedName);
  // Shared e-mail addresses are allowed, but duplicate matching records must fail closed.
  const user = matches.length === 1 ? matches[0] : null;
  if (user && await reserveRecoveryEmail(user.id, 'student_code')) sendRecoveryMailLater(user, 'student_code', null, req);
  res.json({ ok: true, message: GENERIC_CODE_RECOVERY });
});

app.post('/api/recovery/reset-pin', recoveryCompleteLimiter, sameOrigin, async (req, res) => {
  const token = String(req.body?.token || '').trim();
  const credential = String(req.body?.credential ?? req.body?.pin ?? '').trim();
  if (!/^[A-Za-z0-9_-]{32,100}$/.test(token)) return res.status(400).json({ message: 'Link jest nieprawidłowy lub wygasł. Poproś o nowy.' });
  const now = Math.floor(Date.now() / 1000);
  const account = await db.prepare("SELECT u.role FROM recovery_tokens t JOIN users u ON u.id=t.user_id WHERE t.token_hash=? AND t.purpose='pin_reset' AND t.used_at IS NULL AND t.expires_at>? AND u.active=1")
    .get(sha256(token), now);
  if (!account || account.role !== 'admin') return res.status(400).json({ message: 'Link wygasł lub został już użyty. Wróć do logowania i poproś o nowy link.' });
  const isAdmin = true;
  if (isAdmin && (credential.length < 12 || credential.length > 128)) {
    return res.status(400).json({ message: 'Hasło administratora musi mieć co najmniej 12 i maksymalnie 128 znaków.' });
  }
  if (!isAdmin && !/^\d{6,12}$/.test(credential)) {
    return res.status(400).json({ message: 'PIN ucznia musi zawierać od 6 do 12 cyfr.' });
  }
  const resetCredentialHash = await hashCredential(credential, 12);
  try { await db.transaction(async () => {
      // The conditional UPDATE is the single-use claim. Concurrent requests serialize on this row.
      const consumed = await db.prepare("UPDATE recovery_tokens SET used_at=? WHERE token_hash=? AND purpose='pin_reset' AND used_at IS NULL AND expires_at>? AND EXISTS (SELECT 1 FROM users u WHERE u.id=recovery_tokens.user_id AND u.active=1) RETURNING user_id").get(now, sha256(token), now);
      if (!consumed) throw new Error('RESET_TOKEN_USED');
      const userId = consumed.user_id;
      await db.prepare('UPDATE users SET pin_hash=?,failed_attempts=0,locked_until=NULL WHERE id=?').run(resetCredentialHash, userId);
      await db.prepare('DELETE FROM sessions WHERE user_id=?').run(userId);
      await db.prepare("DELETE FROM recovery_tokens WHERE user_id=? AND purpose='pin_reset' AND token_hash!=?").run(userId, sha256(token));
      await logAudit(userId, isAdmin ? 'admin_password_reset_by_email' : 'pin_reset_by_email', 'account', userId);
    }).immediate();
  } catch (err) {
    if (err && err.message === 'RESET_TOKEN_USED') return res.status(400).json({ message: 'Link wygasł lub został już użyty. Wróć do logowania i poproś o nowy link.' });
    throw err;
  }
  res.json({ ok: true, message: isAdmin ? 'Hasło administratora zostało zmienione. Zaloguj się nowym hasłem.' : 'PIN został zmieniony. Zaloguj się przy użyciu nowego PIN-u.' });
});


const PIN_RECOVERY_GENERIC_MESSAGE = 'Jeśli podane informacje pozwalają odnaleźć konto, zgłoszenie zostanie przekazane administratorowi do weryfikacji.';
async function scheduleRecoveryAdminNotice(requestId, baseUrl, createdAtMs) {
  const recipient = await resolveRecoveryAdminEmail();
  if (!recipient || !recoveryConfigured()) return false;
  await db.prepare("INSERT INTO pin_recovery_mail_queue(request_id,user_id,recipient_email,base_url,mail_type,available_at_ms,expires_at_ms,created_at_ms) VALUES(?,NULL,?,?,'admin_notice',?,?,?)")
    .run(requestId, recipient, baseUrl, createdAtMs, createdAtMs + 7 * 24 * 60 * 60 * 1000, createdAtMs);
  await db.prepare("UPDATE pin_recovery_requests SET notification_status='queued' WHERE id=?").run(requestId);
  return true;
}
app.post('/api/recovery/manual-pin-request', manualPinRecoveryLimiter, sameOrigin, async (req, res) => {
  const firstName = bodyText(req.body?.firstName, 60).replace(/\s+/g, ' ');
  const lastName = bodyText(req.body?.lastName, 80).replace(/\s+/g, ' ');
  const className = bodyText(req.body?.className, 12).toUpperCase().replace(/\s+/g, '');
  if (!firstName || !lastName || !className || !/^[\p{L}][\p{L}\s'-]{0,59}$/u.test(firstName) ||
      !/^[\p{L}][\p{L}\s'-]{0,79}$/u.test(lastName) || !/^[0-9]{1,2}[A-Z]{0,2}$/.test(className)) {
    return res.status(200).json({ ok: true, message: PIN_RECOVERY_GENERIC_MESSAGE });
  }
  const candidates = await db.prepare("SELECT id,display_name,class_name,email FROM users WHERE role='student' AND active=1 AND registration_completed_at IS NOT NULL AND upper(replace(class_name,' ',''))=? ORDER BY id LIMIT 200")
    .all(className);
  const wantedName = normIdentity(firstName + ' ' + lastName);
  const matches = candidates.filter((candidate) => normIdentity(candidate.display_name) === wantedName);
  const match = matches.length === 1 ? matches[0] : null;
  const nowMs = Date.now();
  const status = match ? 'pending' : 'unmatched';
  const matchStatus = matches.length === 1 ? 'matched' : matches.length > 1 ? 'ambiguous' : 'unmatched';
  const requestId = await db.transaction(async () => {
    // The throttle check and row creation are atomic per account, including concurrent submissions.
    if (match) {
      if (db.isPostgres) await db.prepare('SELECT id FROM users WHERE id=? FOR UPDATE').get(match.id);
      const stats = await db.prepare('SELECT COUNT(*) AS total, MAX(created_at_ms) AS last_request FROM pin_recovery_requests WHERE user_id=? AND created_at_ms>?')
        .get(match.id, nowMs - 24 * 60 * 60 * 1000);
      if (Number(stats.total) >= 5 || (stats.last_request && Number(stats.last_request) > nowMs - 15 * 60 * 1000)) return null;
    }
    const inserted = await db.prepare("INSERT INTO pin_recovery_requests(user_id,first_name,last_name,class_name,match_status,status,created_at_ms) VALUES(?,?,?,?,?,?,?)")
      .run(match ? match.id : null, firstName, lastName, className, matchStatus, status, nowMs);
    return Number(inserted.lastInsertRowid);
  }).immediate();
  if (!requestId) return res.status(200).json({ ok: true, message: PIN_RECOVERY_GENERIC_MESSAGE });
  const baseUrl = configuredOrigin || (req.protocol + '://' + req.get('host'));
  try {
    await scheduleRecoveryAdminNotice(requestId, baseUrl, nowMs);
  } catch (error) {
    await db.prepare("UPDATE pin_recovery_requests SET notification_status='failed' WHERE id=?").run(requestId);
    console.error('[pin-recovery.notice] unable to queue admin notification: ' + String(error && error.message || 'queue_error').slice(0, 100));
  }
  res.status(200).json({ ok: true, message: PIN_RECOVERY_GENERIC_MESSAGE });
});

app.get('/api/admin/pin-recovery', auth, requirePermission('accounts:manage'), async (_req, res) => {
  const rows = await db.prepare(`SELECT r.id,r.first_name,r.last_name,r.class_name,r.match_status,r.status,r.notification_status,
    r.created_at_ms,r.reviewed_at_ms,r.reviewed_by,u.display_name AS student_name,u.email AS student_email,u.class_name AS student_class,
    c.status AS temporary_pin_status,c.sent_at_ms AS pin_sent_at_ms,c.expires_at_ms AS pin_expires_at_ms,
    q.status AS mail_status,q.last_error AS mail_error,q.attempts AS mail_attempts
    FROM pin_recovery_requests r LEFT JOIN users u ON u.id=r.user_id
    LEFT JOIN pin_recovery_credentials c ON c.user_id=r.user_id AND c.request_id=r.id
    LEFT JOIN pin_recovery_mail_queue q ON q.request_id=r.id AND q.mail_type='student_temporary_pin'
    WHERE r.status IN ('pending','queued','sent','rejected','failed','unmatched') AND r.match_status IN ('matched','unmatched','ambiguous')
    ORDER BY CASE r.status WHEN 'pending' THEN 0 WHEN 'queued' THEN 1 ELSE 2 END,r.created_at_ms DESC LIMIT 100`).all();
  res.json({ requests: rows.map((row) => ({
    id: Number(row.id), firstName: row.first_name, lastName: row.last_name, name: row.student_name || (row.first_name + ' ' + row.last_name),
    className: row.student_class || row.class_name, email: row.student_email || null,
    matchStatus: row.match_status, status: row.status, notificationStatus: row.notification_status,
    createdAtMs: Number(row.created_at_ms), reviewedAtMs: row.reviewed_at_ms == null ? null : Number(row.reviewed_at_ms),
    temporaryPinStatus: row.temporary_pin_status || null, pinSentAtMs: row.pin_sent_at_ms == null ? null : Number(row.pin_sent_at_ms),
    pinExpiresAtMs: row.pin_expires_at_ms == null ? null : Number(row.pin_expires_at_ms),
    mailStatus: row.mail_status || null, mailError: row.mail_error || null, mailAttempts: Number(row.mail_attempts || 0),
  })) });
});

app.post('/api/admin/pin-recovery/:id/approve', auth, requirePermission('accounts:manage'), sameOrigin, writeLimiter, async (req, res) => {
  const requestId = Number(req.params.id);
  if (!Number.isSafeInteger(requestId) || requestId < 1) return res.status(400).json({ message: 'Nieprawidłowe zgłoszenie.' });
  if (!recoveryConfigured()) return res.status(503).json({ message: 'Poczta SMTP nie jest jeszcze skonfigurowana. Zgłoszenie pozostaje oczekujące.' });
  const pin = generateTemporaryPin();
  const pinHash = await hashCredential(pin, 12);
  const encrypted = encryptTemporaryPin(pin);
  const nowMs = Date.now();
  const appUrl = configuredOrigin || (process.env.APP_BASE_URL || '').trim();
  if (!appUrl) return res.status(503).json({ message: 'Brakuje adresu aplikacji APP_BASE_URL.' });
  let recipient = null;
  try {
    await db.transaction(async () => {
      const lockSql = db.isPostgres ? 'SELECT * FROM pin_recovery_requests WHERE id=? FOR UPDATE' : 'SELECT * FROM pin_recovery_requests WHERE id=?';
      const request = await db.prepare(lockSql).get(requestId);
      if (!request || request.match_status !== 'matched' || request.status !== 'pending' || !request.user_id) throw new Error('PIN_RECOVERY_NOT_PENDING');
      const userSql = db.isPostgres ? "SELECT id,email,active,role,registration_completed_at FROM users WHERE id=? FOR UPDATE" : "SELECT id,email,active,role,registration_completed_at FROM users WHERE id=?";
      const user = await db.prepare(userSql).get(request.user_id);
      if (!user || user.role !== 'student' || !user.active || !user.registration_completed_at || !validEmail(user.email)) throw new Error('PIN_RECOVERY_USER_NOT_ELIGIBLE');
      recipient = normEmail(user.email);
      await db.prepare("UPDATE pin_recovery_mail_queue SET status='cancelled',pin_ciphertext=NULL,pin_iv=NULL,pin_tag=NULL,pin_hash=NULL,locked_until_ms=NULL,last_error='superseded' WHERE user_id=? AND mail_type='student_temporary_pin' AND status IN ('queued','processing')").run(user.id);
      const prior = await db.prepare('SELECT status,prior_pin_was_temporary,sent_at_ms FROM pin_recovery_credentials WHERE user_id=?').get(user.id);
      let priorPinWasTemporary = prior && Number(prior.prior_pin_was_temporary) === 1 ? 1 : 0;
      if (prior && prior.status === 'used') priorPinWasTemporary = 0;
      else if (prior && (['active','expired','superseded'].includes(prior.status) ||
          ((prior.status === 'cancelled' || prior.status === 'failed') && prior.sent_at_ms != null))) priorPinWasTemporary = 1;
      await db.prepare(`INSERT INTO pin_recovery_credentials(user_id,request_id,status,prior_pin_was_temporary,updated_at_ms)
        VALUES(?,?,'pending_delivery',?,?)
        ON CONFLICT(user_id) DO UPDATE SET request_id=excluded.request_id,status='pending_delivery',
        prior_pin_was_temporary=excluded.prior_pin_was_temporary,
        sent_at_ms=NULL,expires_at_ms=NULL,login_used_at_ms=NULL,updated_at_ms=excluded.updated_at_ms`)
        .run(user.id, requestId, priorPinWasTemporary, nowMs);
      await db.prepare("UPDATE pin_recovery_credentials SET status='superseded',updated_at_ms=? WHERE user_id=? AND status='active' AND request_id<>?")
        .run(nowMs, user.id, requestId);
      await db.prepare("UPDATE pin_recovery_requests SET status='queued',reviewed_by=?,reviewed_at_ms=? WHERE id=? AND status='pending'")
        .run(req.user.id, nowMs, requestId);
      await db.prepare("INSERT INTO pin_recovery_mail_queue(request_id,user_id,recipient_email,base_url,mail_type,pin_ciphertext,pin_iv,pin_tag,pin_hash,available_at_ms,expires_at_ms,created_at_ms) VALUES(?,?,?,?, 'student_temporary_pin',?,?,?,?,?,?,?)")
        .run(requestId, user.id, recipient, appUrl, encrypted.pinCiphertext, encrypted.pinIv, encrypted.pinTag, pinHash, nowMs, nowMs + 24 * 60 * 60 * 1000, nowMs);
      await db.prepare("UPDATE users SET failed_attempts=0,locked_until=NULL WHERE id=?").run(user.id);
      await db.prepare('DELETE FROM sessions WHERE user_id=?').run(user.id);
      await logAudit(req.user.id, 'pin_recovery_approved', 'pin_recovery_request', requestId, { studentId: user.id, recipientValidated: true });
    }).immediate();
  } catch (error) {
    if (error && ['PIN_RECOVERY_NOT_PENDING','PIN_RECOVERY_USER_NOT_ELIGIBLE'].includes(error.message)) {
      return res.status(409).json({ message: error.message === 'PIN_RECOVERY_NOT_PENDING' ? 'Zgłoszenie nie jest już oczekujące.' : 'Nie można bezpiecznie wysłać PIN-u. Sprawdź konto ucznia i przypisany adres e-mail.' });
    }
    throw error;
  }
  res.json({ ok: true, message: 'Zatwierdzono zgłoszenie. Tymczasowy PIN zostanie wysłany na adres zapisany na koncie ucznia.', recipientMasked: recipient.replace(/^(.).+(@.+)$/, '$1•••$2') });
});

app.post('/api/admin/pin-recovery/:id/reject', auth, requirePermission('accounts:manage'), sameOrigin, writeLimiter, async (req, res) => {
  const requestId = Number(req.params.id);
  if (!Number.isSafeInteger(requestId) || requestId < 1) return res.status(400).json({ message: 'Nieprawidłowe zgłoszenie.' });
  const nowMs = Date.now();
  const result = await db.transaction(async () => {
    const sql = db.isPostgres ? 'SELECT * FROM pin_recovery_requests WHERE id=? FOR UPDATE' : 'SELECT * FROM pin_recovery_requests WHERE id=?';
    const request = await db.prepare(sql).get(requestId);
    if (!request || !['pending','unmatched'].includes(request.status)) return false;
    await db.prepare("UPDATE pin_recovery_requests SET status='rejected',reviewed_by=?,reviewed_at_ms=? WHERE id=? AND status IN ('pending','unmatched')")
      .run(req.user.id, nowMs, requestId);
    await db.prepare("UPDATE pin_recovery_mail_queue SET status='cancelled',pin_ciphertext=NULL,pin_iv=NULL,pin_tag=NULL,pin_hash=NULL,locked_until_ms=NULL,last_error='request_rejected' WHERE request_id=? AND status IN ('queued','processing')").run(requestId);
    await logAudit(req.user.id, 'pin_recovery_rejected', 'pin_recovery_request', requestId);
    return true;
  }).immediate();
  if (!result) return res.status(409).json({ message: 'Zgłoszenie nie jest już oczekujące.' });
  res.json({ ok: true });
});

app.post('/api/admin/pin-recovery/:id/cancel', auth, requirePermission('accounts:manage'), sameOrigin, writeLimiter, async (req, res) => {
  const requestId = Number(req.params.id);
  if (!Number.isSafeInteger(requestId) || requestId < 1) return res.status(400).json({ message: 'Nieprawidłowe zgłoszenie.' });
  const nowMs = Date.now();
  const result = await db.transaction(async () => {
    const sql = db.isPostgres ? 'SELECT user_id,status FROM pin_recovery_requests WHERE id=? FOR UPDATE' : 'SELECT user_id,status FROM pin_recovery_requests WHERE id=?';
    const request = await db.prepare(sql).get(requestId);
    if (!request || !request.user_id) return false;
    const revoked = await db.prepare("UPDATE pin_recovery_credentials SET status='cancelled',updated_at_ms=? WHERE user_id=? AND request_id=? AND status IN ('active','pending_delivery')")
      .run(nowMs, request.user_id, requestId);
    if (!revoked.changes) return false;
    await db.prepare("UPDATE pin_recovery_mail_queue SET status='cancelled',pin_ciphertext=NULL,pin_iv=NULL,pin_tag=NULL,pin_hash=NULL,locked_until_ms=NULL,last_error='pin_cancelled' WHERE request_id=? AND status IN ('queued','processing')").run(requestId);
    await db.prepare("UPDATE pin_recovery_requests SET status='cancelled',reviewed_by=?,reviewed_at_ms=? WHERE id=?")
      .run(req.user.id, nowMs, requestId);
    await db.prepare('DELETE FROM sessions WHERE user_id=?').run(request.user_id);
    await logAudit(req.user.id, 'temporary_pin_cancelled', 'pin_recovery_request', requestId, { studentId: request.user_id });
    return true;
  }).immediate();
  if (!result) return res.status(404).json({ message: 'Nie znaleziono aktywnego tymczasowego PIN-u.' });
  res.json({ ok: true });
});

app.get('/api/admin/pin-recovery/:id/status', auth, requirePermission('accounts:manage'), async (req, res) => {
  const requestId = Number(req.params.id);
  if (!Number.isSafeInteger(requestId) || requestId < 1) return res.status(400).json({ message: 'Nieprawidłowe zgłoszenie.' });
  const request = await db.prepare('SELECT id,status,notification_status,created_at_ms FROM pin_recovery_requests WHERE id=?').get(requestId);
  if (!request) return res.status(404).json({ message: 'Nie znaleziono zgłoszenia.' });
  const jobs = await db.prepare("SELECT mail_type,status,attempts,sent_at_ms,last_error FROM pin_recovery_mail_queue WHERE request_id=? ORDER BY id DESC").all(requestId);
  res.json({ request: { id: Number(request.id), status: request.status, notificationStatus: request.notification_status, createdAtMs: Number(request.created_at_ms) }, mail: jobs.map(job => ({ type: job.mail_type, status: job.status, attempts: Number(job.attempts), sentAtMs: job.sent_at_ms == null ? null : Number(job.sent_at_ms), error: job.last_error || null })) });
});

app.get('/api/recovery/temporary-pin/status', auth, async (req, res) => {
  if (req.user.role !== 'student' || !req.mustChangePin) return res.json({ required: false });
  const row = await db.prepare("SELECT status,sent_at_ms,expires_at_ms FROM pin_recovery_credentials WHERE user_id=?").get(req.user.id);
  if (!row || row.status !== 'active' || !row.expires_at_ms || Number(row.expires_at_ms) <= Date.now()) {
    await db.prepare("UPDATE sessions SET must_change_pin=0 WHERE token_hash=?").run(req.sessionHash);
    clearCookie(res);
    await db.prepare('DELETE FROM sessions WHERE token_hash=?').run(req.sessionHash);
    return res.status(401).json({ message: 'Tymczasowy PIN wygasł lub został unieważniony. Zgłoś odzyskanie dostępu ponownie.' });
  }
  res.json({ required: true, expiresAtMs: Number(row.expires_at_ms) });
});

app.post('/api/recovery/temporary-pin/change', auth, role('student'), sameOrigin, writeLimiter, async (req, res) => {
  if (!req.mustChangePin) return res.status(409).json({ message: 'Nie ma aktywnego tymczasowego PIN-u do zmiany.' });
  const pin = String(req.body?.pin || '').trim();
  const confirmPin = String(req.body?.confirmPin || '').trim();
  if (!/^\d{6,12}$/.test(pin)) return res.status(400).json({ message: 'Nowy PIN musi zawierać od 6 do 12 cyfr.' });
  if (pin !== confirmPin) return res.status(400).json({ message: 'Wpisane PIN-y nie są identyczne.' });
  const newHash = await hashCredential(pin, 12);
  const nowMs = Date.now();
  const changed = await db.transaction(async () => {
    const sql = db.isPostgres ? "SELECT * FROM pin_recovery_credentials WHERE user_id=? FOR UPDATE" : 'SELECT * FROM pin_recovery_credentials WHERE user_id=?';
    const recovery = await db.prepare(sql).get(req.user.id);
    if (!req.mustChangePin || !recovery || recovery.status !== 'active' || !recovery.expires_at_ms || Number(recovery.expires_at_ms) <= nowMs) return 'expired';
    const userSql = db.isPostgres ? 'SELECT pin_hash FROM users WHERE id=? FOR UPDATE' : 'SELECT pin_hash FROM users WHERE id=?';
    const currentUser = await db.prepare(userSql).get(req.user.id);
    if (!currentUser) return 'expired';
    if (await compareCredential(pin, currentUser.pin_hash)) return 'same';
    const updated = await db.prepare("UPDATE pin_recovery_credentials SET status='used',updated_at_ms=? WHERE user_id=? AND status='active' AND expires_at_ms>?")
      .run(nowMs, req.user.id, nowMs);
    if (!updated.changes) return 'expired';
    await db.prepare('UPDATE users SET pin_hash=?,failed_attempts=0,locked_until=NULL WHERE id=?').run(newHash, req.user.id);
    await db.prepare('DELETE FROM sessions WHERE user_id=? AND token_hash<>?').run(req.user.id, req.sessionHash);
    await db.prepare('UPDATE sessions SET must_change_pin=0 WHERE token_hash=?').run(req.sessionHash);
    await logAudit(req.user.id, 'temporary_pin_changed', 'student_account', req.user.id);
    return 'changed';
  }).immediate();
  if (changed === 'same') return res.status(400).json({ message: 'Nowy PIN musi być inny niż tymczasowy PIN.' });
  if (changed !== 'changed') return res.status(409).json({ message: 'Tymczasowy PIN wygasł lub został unieważniony. Zgłoś odzyskanie dostępu ponownie.' });
  res.json({ ok: true, message: 'PIN został zmieniony. Możesz korzystać z aplikacji.' });
});

app.post('/api/admin/students', auth, requirePermission('accounts:manage'), sameOrigin, writeLimiter, async (req, res) => {
  const name = bodyText(req.body?.name, 100), cls = bodyText(req.body?.className, 12).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8), email = normEmail(req.body?.email);
  if (name.length < 2 || cls.length < 1 || (email && !validEmail(email))) return res.status(400).json({ message: 'Podaj imię i nazwisko, klasę oraz — opcjonalnie — prawidłowy e-mail.' });
  let code;
  for (let i=0;i<20;i++) {
    const raw = Array.from({length:12}, randomChar).join('');
    const candidate = `${cls}-${raw.slice(0,4)}-${raw.slice(4,8)}-${raw.slice(8)}`;
    if (!await db.prepare('SELECT 1 FROM users WHERE login_code=?').get(candidate)) { code=candidate; break; }
  }
  if (!code) return res.status(500).json({ message: 'Nie udało się wygenerować unikalnego kodu. Spróbuj ponownie.' });
  // Until claimed, the random unknown hash prevents use of any predictable starter PIN.
  const placeholderPinHash = await hashCredential(crypto.randomBytes(24).toString('hex'), 12);
  const info = await db.prepare(`INSERT INTO users(display_name,role,class_name,email,login_code,pin_hash) VALUES(?,'student',?,?,?,?)`).run(name, cls, email || null, code, placeholderPinHash);
  await logAudit(req.user.id, 'created', 'student_account', info.lastInsertRowid);
  res.status(201).json({ id: Number(info.lastInsertRowid), name, class: cls, loginCode: code, message: 'Konto utworzono. Przekaż uczniowi kod rejestracji; uczeń sam ustawi PIN i e-mail.' });
});
app.patch('/api/admin/students/:id/council-role', auth, requirePermission('accounts:manage'), sameOrigin, writeLimiter, async (req, res) => {
  const id = Number(req.params.id);
  const enabled = req.body?.enabled;
  if (!Number.isSafeInteger(id) || id < 1 || typeof enabled !== 'boolean') {
    return res.status(400).json({ message: 'Nieprawidłowe żądanie zmiany roli samorządu.' });
  }
  let changed = false;
  let validationError = null;
  const now = Math.floor(Date.now() / 1000);
  await db.transaction(async () => {
    // Lock the account row in PostgreSQL so a concurrent deactivation cannot race with a role grant.
    // SQLite uses BEGIN IMMEDIATE for this transaction and therefore serializes competing writes.
    const student = await db.prepare(`SELECT id,role,active,registration_completed_at FROM users WHERE id=?${db.isPostgres ? ' FOR UPDATE' : ''}`).get(id);
    if (!student || student.role !== 'student') {
      validationError = 'NOT_FOUND';
      return;
    }
    if (enabled && (Number(student.active) !== 1 || !student.registration_completed_at)) {
      validationError = 'NOT_ELIGIBLE';
      return;
    }

    const current = await db.prepare('SELECT active FROM council_memberships WHERE user_id=?').get(id);
    const isActive = Number(current?.active) === 1;
    if (enabled && !isActive) {
      await db.prepare(`INSERT INTO council_memberships(user_id,active,assigned_by,assigned_at,revoked_at)
        VALUES(?,1,?,?,NULL)
        ON CONFLICT(user_id) DO UPDATE SET active=1,assigned_by=excluded.assigned_by,assigned_at=excluded.assigned_at,revoked_at=NULL`)
        .run(id, req.user.id, now);
      changed = true;
    } else if (!enabled && isActive) {
      await db.prepare('UPDATE council_memberships SET active=0,revoked_at=? WHERE user_id=? AND active=1').run(now, id);
      changed = true;
    }

    if (changed) {
      await db.prepare('DELETE FROM sessions WHERE user_id=?').run(id);
      await logAudit(req.user.id, enabled ? 'granted_council_role' : 'revoked_council_role',
        'student_account', id, { role: 'council', active: enabled });
    }
  }).immediate();

  if (validationError === 'NOT_FOUND') {
    return res.status(404).json({ message: 'Nie znaleziono konta ucznia.' });
  }
  if (validationError === 'NOT_ELIGIBLE') {
    return res.status(409).json({ message: 'Rola samorządu może być przyznana wyłącznie aktywnemu, zarejestrowanemu uczniowi.' });
  }

  return res.json({
    ok: true,
    active: enabled,
    changed,
    message: enabled ? (changed ? 'Przyznano rolę samorządu. Uczeń musi zalogować się ponownie.' : 'Uczeń ma już aktywną rolę samorządu.')
      : (changed ? 'Odebrano rolę samorządu. Uczeń musi zalogować się ponownie.' : 'Uczeń nie miał aktywnej roli samorządu.'),
  });
});

app.post('/api/admin/students/:id/reset-pin', auth, requirePermission('accounts:manage'), sameOrigin, writeLimiter, async (req, res) => {
  const id = Number(req.params.id), student = await db.prepare("SELECT * FROM users WHERE id=? AND role='student'").get(id);
  if (!student) return res.status(404).json({ message: 'Nie znaleziono konta ucznia.' });
  const pin = randomPin();
  const pinHash = await hashCredential(pin, 12);
  await db.transaction(async () => {
    await db.prepare('UPDATE users SET pin_hash=?,failed_attempts=0,locked_until=NULL WHERE id=?').run(pinHash,id);
    // Credential resets must revoke existing sessions and any still-valid email reset links.
    await db.prepare('DELETE FROM sessions WHERE user_id=?').run(id);
    await db.prepare("DELETE FROM recovery_tokens WHERE user_id=? AND purpose='pin_reset'").run(id);
    await cancelPendingPinResetMessages(id, 'admin_pin_reset');
    await logAudit(req.user.id,'reset_pin','student_account',id,{credentialReset:true});
  }).immediate();
  res.json({ loginCode: student.login_code, pin, name: student.display_name, class: student.class_name, message: 'Nowy PIN zapisany. Poprzedni PIN przestał działać; uczeń musi zalogować się ponownie.' });
});
app.patch('/api/admin/students/:id/email', auth, requirePermission('accounts:manage'), sameOrigin, writeLimiter, async (req, res) => {
  const id = Number(req.params.id), email = normEmail(req.body?.email);
  if (!validEmail(email)) return res.status(400).json({ message: 'Podaj prawidłowy adres e-mail.' });
  const student = await db.prepare("SELECT id FROM users WHERE id=? AND role='student'").get(id);
  if (!student) return res.status(404).json({ message: 'Nie znaleziono konta ucznia.' });
  await db.transaction(async () => {
    await db.prepare('UPDATE users SET email=? WHERE id=?').run(email, id);
    // A recovery link issued to the previous address must not survive an email change.
    await db.prepare("DELETE FROM recovery_tokens WHERE user_id=? AND purpose='pin_reset'").run(id);
    await cancelPendingPinResetMessages(id, 'recovery_email_changed');
    await logAudit(req.user.id, 'updated_recovery_email', 'student_account', id);
  }).immediate();
  res.json({ ok: true, message: 'Zaktualizowano e-mail odzyskiwania.' });
});

app.patch('/api/admin/students/:id/active', auth, requirePermission('accounts:manage'), sameOrigin, writeLimiter, async (req, res) => {
  const id = Number(req.params.id), active = req.body?.active === true ? 1 : req.body?.active === false ? 0 : null;
  if (!active && active !== 0) return res.status(400).json({ message: 'Nieprawidłowy status.' });
  let notFound = false;
  await db.transaction(async () => {
    // Match the council-role grant/revoke lock so a concurrent activation change
    // cannot leave an active council membership on a deactivated account.
    const student = await db.prepare(`SELECT id FROM users WHERE id=? AND role='student'${db.isPostgres ? ' FOR UPDATE' : ''}`).get(id);
    if (!student) {
      notFound = true;
      return;
    }
    await db.prepare('UPDATE users SET active=?,failed_attempts=0,locked_until=NULL WHERE id=?').run(active,id);
    if (!active) {
      const revokedAt = Math.floor(Date.now() / 1000);
      await db.prepare('UPDATE council_memberships SET active=0,revoked_at=? WHERE user_id=? AND active=1').run(revokedAt,id);
      await db.prepare('DELETE FROM sessions WHERE user_id=?').run(id);
      await db.prepare("DELETE FROM recovery_tokens WHERE user_id=? AND purpose='pin_reset'").run(id);
      await cancelPendingPinResetMessages(id, 'account_deactivated');
    }
    await logAudit(req.user.id,'updated','student_account',id,{active:!!active});
  }).immediate();
  if (notFound) return res.status(404).json({ message: 'Nie znaleziono konta ucznia.' });
  res.json({ ok: true, message: active ? 'Konto aktywowano.' : 'Konto dezaktywowano.' });
});

app.post('/api/admin/surveys', auth, requirePermission('surveys:manage'), sameOrigin, writeLimiter, async (req,res)=>{
  const title=bodyText(req.body?.title,120), description=bodyText(req.body?.description,2000), type=req.body?.type==='ZWYKŁA'?'ZWYKŁA':'ANONIMOWA';
  const points=type==='ANONIMOWA'?0:bodyInt(req.body?.points,0,10,1), questions=Array.isArray(req.body?.questions)?req.body.questions.slice(0,12):[];
  if(title.length<2 || !questions.length) return res.status(400).json({message:'Podaj tytuł i co najmniej jedno pytanie.'});
  for (const q of questions) { if(!q || !['single','rating','text'].includes(q.type) || bodyText(q.label,240).length<2 || (q.type==='single' && (!Array.isArray(q.options)||q.options.length<2))) return res.status(400).json({message:'Sprawdź konstrukcję pytań ankiety.'}); }
  const normalized=questions.map((q,i)=>({id:String(q.id||`q${i+1}`).slice(0,32),type:q.type,label:bodyText(q.label,240),required:q.required!==false,options:q.type==='single'?q.options.map(x=>bodyText(x,100)).filter(Boolean).slice(0,8):[]}));
  const info=await db.prepare('INSERT INTO surveys(title,description,anonymous,points,status,questions_json,created_by) VALUES(?,?,?,?,?,?,?)').run(title,description,type==='ANONIMOWA'?1:0,points,'active',JSON.stringify(normalized),req.user.id);
  await logAudit(req.user.id,'created','survey',info.lastInsertRowid); res.status(201).json({ok:true,id:Number(info.lastInsertRowid),message:'Ankietę opublikowano.'});
});
app.patch('/api/admin/surveys/:id/status', auth, requirePermission('surveys:manage'), sameOrigin, writeLimiter, async (req,res)=>{
  const status=req.body?.status==='active'?'active':req.body?.status==='closed'?'closed':null; if(!status)return res.status(400).json({message:'Nieprawidłowy status.'});
  const id=Number(req.params.id); const info=await db.prepare('UPDATE surveys SET status=? WHERE id=?').run(status,id); if(!info.changes)return res.status(404).json({message:'Nie znaleziono ankiety.'}); await logAudit(req.user.id,'updated','survey',id,{status}); res.json({ok:true});
});
app.post('/api/admin/events', auth, requirePermission('events:manage'), sameOrigin, writeLimiter, async (req,res)=>{
  const title=bodyText(req.body?.title,120), date=bodyText(req.body?.date,80), time=bodyText(req.body?.time,20), place=bodyText(req.body?.place,160), description=bodyText(req.body?.description,2000), capacity=bodyInt(req.body?.capacity,1,1000,30);
  if(title.length<2||!date||!time||place.length<2)return res.status(400).json({message:'Uzupełnij nazwę, datę, godzinę i miejsce.'});
  if (!isValidEventDateTime(date, time)) return res.status(400).json({ message: 'Podaj prawidłową datę w formacie RRRR-MM-DD i godzinę w formacie HH:MM.' });
  try {
    // Zapis wydarzenia i wpisu w dzienniku muszą się udać razem albo zostać wycofane razem.
    const saveEvent=db.transaction(async () =>{
      const info=await db.prepare("INSERT INTO events(title,date,time,place,description,capacity,status,created_by) VALUES(?,?,?,?,?,?,'open',?)").run(title,date,time,place,description,capacity,req.user.id);
      const id=Number(info.lastInsertRowid);
      await logAudit(req.user.id,'created','event',id);
      return id;
    });
    const id=await saveEvent();
    return res.status(201).json({ok:true,id,message:'Wydarzenie opublikowano.'});
  } catch(err) {
    console.error('[events.create] Nie udało się zapisać wydarzenia:',err && (err.code||err.name)||'Error',err && err.message||'nieznany błąd');
    return res.status(500).json({message:'Serwer nie zapisał wydarzenia. Spróbuj ponownie. Jeśli problem się powtarza, administrator może sprawdzić logi serwera.'});
  }
});
app.patch('/api/admin/events/:id/status', auth, requirePermission('events:manage'), sameOrigin, writeLimiter, async (req,res)=>{
  const id=Number(req.params.id), status=req.body?.status==='open'?'open':req.body?.status==='closed'?'closed':null;if(!status)return res.status(400).json({message:'Nieprawidłowy status.'});
  const result=await db.prepare('UPDATE events SET status=? WHERE id=?').run(status,id);if(!result.changes)return res.status(404).json({message:'Nie znaleziono wydarzenia.'});await logAudit(req.user.id,'updated','event',id,{status});res.json({ok:true});
});
app.post('/api/admin/events/:id/feedback/open', auth, requirePermission('events:manage'), sameOrigin, writeLimiter, async (req,res)=>{
  const id=Number(req.params.id), result=await db.prepare('UPDATE events SET feedback_enabled=1 WHERE id=?').run(id); if(!result.changes)return res.status(404).json({message:'Nie znaleziono wydarzenia.'});await logAudit(req.user.id,'opened_feedback','event',id);res.json({ok:true});
});
app.post('/api/admin/feedback', auth, requirePermission('feedback:manage'), sameOrigin, writeLimiter, async (req,res)=>{
  const form=normalizeFeedback(req.body);if(!form.ok)return res.status(400).json({message:form.message});
  const x=form.data; const info=await db.prepare('INSERT INTO feedback_forms(title,description,related_event,category,is_short,points,anonymous,status,questions_json,created_by) VALUES(?,?,?,?,?,?,?,\'active\',?,?)').run(x.title,x.description,x.relatedEvent,x.category,x.short?1:0,x.points,x.anonymous?1:0,JSON.stringify(x.questions),req.user.id);
  await logAudit(req.user.id,'created','feedback',info.lastInsertRowid);res.status(201).json({ok:true,id:Number(info.lastInsertRowid),message:'Formularz opinii opublikowano.'});
});
app.put('/api/admin/feedback/:id', auth, requirePermission('feedback:manage'), sameOrigin, writeLimiter, async (req,res)=>{
  const form=normalizeFeedback(req.body);if(!form.ok)return res.status(400).json({message:form.message});const x=form.data,id=Number(req.params.id);
  const info=await db.prepare('UPDATE feedback_forms SET title=?,description=?,related_event=?,category=?,is_short=?,points=?,anonymous=?,questions_json=? WHERE id=?').run(x.title,x.description,x.relatedEvent,x.category,x.short?1:0,x.points,x.anonymous?1:0,JSON.stringify(x.questions),id);
  if(!info.changes)return res.status(404).json({message:'Nie znaleziono formularza.'});await logAudit(req.user.id,'updated','feedback',id);res.json({ok:true,message:'Formularz zaktualizowano.'});
});
function normalizeFeedback(body){
  const title=bodyText(body?.title,120),description=bodyText(body?.description,2000),category=bodyText(body?.category,60)||'Konsultacje',relatedEvent=bodyText(body?.relatedEvent,120),questions=Array.isArray(body?.questions)?body.questions.slice(0,12):[],short=!!body?.short,anonymous=body?.anonymous!==false,points=anonymous?0:bodyInt(body?.points,0,10,2);
  if(title.length<2||!questions.length)return {ok:false,message:'Podaj tytuł i przynajmniej jedno pytanie.'};
  for(const q of questions){if(!q||!['single','rating','text'].includes(q.type)||bodyText(q.label,240).length<2||(q.type==='single'&&(!Array.isArray(q.options)||q.options.length<2)))return {ok:false,message:'Sprawdź konstrukcję pytań formularza.'};}
  const normalized=questions.map((q,i)=>({id:String(q.id||`q${i+1}`).slice(0,32),type:q.type,label:bodyText(q.label,240),required:q.required!==false,options:q.type==='single'?q.options.map(o=>bodyText(o,100)).filter(Boolean).slice(0,8):[]}));
  return {ok:true,data:{title,description,category,relatedEvent,points,questions:normalized,short,anonymous}};
}
app.patch('/api/admin/feedback/:id/status', auth, requirePermission('feedback:manage'), sameOrigin, writeLimiter, async (req,res)=>{
  const id=Number(req.params.id),status=req.body?.status==='active'?'active':req.body?.status==='closed'?'closed':null;if(!status)return res.status(400).json({message:'Nieprawidłowy status.'});
  const info=await db.prepare('UPDATE feedback_forms SET status=? WHERE id=?').run(status,id);if(!info.changes)return res.status(404).json({message:'Nie znaleziono formularza.'});await logAudit(req.user.id,'updated','feedback',id,{status});res.json({ok:true});
});

// Archive instead of hard-delete: registrations, votes, feedback and audit history remain intact.
const adminArchiveTables = Object.freeze({
  survey: { table: 'surveys', auditType: 'survey' },
  event: { table: 'events', auditType: 'event' },
  feedback: { table: 'feedback_forms', auditType: 'feedback' },
  idea: { table: 'ideas', auditType: 'idea' },
  impact: { table: 'impacts', auditType: 'impact' },
});
app.patch('/api/admin/archive/:type/:id', auth, requirePermission('content:archive'), sameOrigin, writeLimiter, async (req,res)=>{
  const target = adminArchiveTables[String(req.params.type || '')];
  const id = Number(req.params.id);
  const archived = req.body?.archived === true ? 1 : req.body?.archived === false ? 0 : null;
  if (!target || !Number.isSafeInteger(id) || id < 1 || archived === null) {
    return res.status(400).json({ message: 'Nieprawidłowe żądanie archiwizacji.' });
  }
  const result = await db.transaction(async () => {
    const info = await db.prepare('UPDATE ' + target.table + ' SET archived=? WHERE id=?').run(archived,id);
    if (!info.changes) return false;
    await logAudit(req.user.id, archived ? 'archived' : 'restored', target.auditType, id);
    return true;
  }).immediate();
  if (!result) return res.status(404).json({ message: 'Nie znaleziono elementu.' });
  res.json({ ok: true, archived: !!archived, message: archived ? 'Element przeniesiono do archiwum.' : 'Element przywrócono.' });
});
app.post('/api/admin/ideas', auth, requirePermission('ideas:manage'), sameOrigin, writeLimiter, async (req,res)=>{
  const title=bodyText(req.body?.title,120),description=bodyText(req.body?.description,2000),category=bodyText(req.body?.category,60)||'Inne';
  if(title.length<3||description.length<5)return res.status(400).json({message:'Wpisz tytuł i opis pomysłu.'});
  const info=await db.prepare("INSERT INTO ideas(title,description,category,status,council_reply,user_id) VALUES(?,?,?,'Nowy','Dodano przez administratora.',?)").run(title,description,category,req.user.id);
  await logAudit(req.user.id,'created','idea',info.lastInsertRowid);res.status(201).json({ok:true,message:'Pomysł dodano do systemu.'});
});
app.patch('/api/admin/ideas/:id', auth, requirePermission('ideas:manage'), sameOrigin, writeLimiter, async (req,res)=>{
  const id=Number(req.params.id), status=bodyText(req.body?.status,50), reply=bodyText(req.body?.reply,2000); const allowed=['Nowy','Analizujemy','W trakcie','Zrealizowany','Nie możemy zrealizować'];
  if(!allowed.includes(status))return res.status(400).json({message:'Nieprawidłowy status pomysłu.'});const info=await db.prepare('UPDATE ideas SET status=?,council_reply=? WHERE id=?').run(status,reply,id);if(!info.changes)return res.status(404).json({message:'Nie znaleziono pomysłu.'});await logAudit(req.user.id,'updated','idea',id,{status,replyChanged:Boolean(reply)});res.json({ok:true,message:'Zapisano status i odpowiedź samorządu.'});
});
app.post('/api/admin/impact', auth, requirePermission('impact:manage'), sameOrigin, writeLimiter, async (req,res)=>{
  const title=bodyText(req.body?.title,120),description=bodyText(req.body?.description,2000),status=bodyText(req.body?.status,50);
  if(title.length<2||description.length<2||!['ZREALIZOWANY','W TRAKCIE','ANALIZUJEMY','NIE MOŻEMY ZREALIZOWAĆ'].includes(status))return res.status(400).json({message:'Uzupełnij tytuł, opis i status.'});
  const info=await db.prepare('INSERT INTO impacts(title,status,description,created_by) VALUES(?,?,?,?)').run(title,status,description,req.user.id);await logAudit(req.user.id,'created','impact',info.lastInsertRowid);res.status(201).json({ok:true});
});

app.post('/api/student/vote', auth, requirePermission('student:participate'), sameOrigin, writeLimiter, async (req,res)=>{
  const surveyId=Number(req.body?.surveyId), survey=await db.prepare('SELECT * FROM surveys WHERE id=?').get(surveyId);
  if(!survey||survey.status!=='active'||Number(survey.archived)===1)return res.status(409).json({message:'Ankieta nie jest już aktywna.'});
  const answers=Array.isArray(req.body?.answers)?req.body.answers:[], questions=jparse(survey.questions_json,[]);
  if(!answers.length || !answers.some(a=>bodyText(a.answer,2000)))return res.status(400).json({message:'Uzupełnij przynajmniej jedną odpowiedź.'});
  if(answers.some(a=>!questions.some(q=>String(q.id)===String(a.questionId))))return res.status(400).json({message:'Nieprawidłowa odpowiedź w formularzu.'});
  for(const q of questions){const answer=answers.find(a=>String(a.questionId)===String(q.id))?.answer||'';if(q.required&& !bodyText(answer,2000))return res.status(400).json({message:`Uzupełnij pytanie: ${q.label}`});if(answer&&q.type==='single'&&!q.options.includes(answer))return res.status(400).json({message:'Wybrana opcja nie należy do ankiety.'});if(answer&&q.type==='rating'&&!['1','2','3','4','5'].includes(String(answer)))return res.status(400).json({message:'Ocena musi mieścić się w skali 1–5.'});}
  const anonymous = !!survey.anonymous;
  const pointsAwarded = anonymous ? 0 : Number(survey.points) || 0;
  try {
    await db.transaction(async () => {
      // Anonymous-mode participation is tracked only to enforce one submission per account.
      // A fixed sentinel removes the precise per-account timestamp that could be matched to a response.
      await db.prepare('INSERT INTO survey_vote_marks(survey_id,user_id,created_at) VALUES(?,?,?)')
        .run(surveyId, req.user.id, anonymous ? 0 : Math.floor(Date.now() / 1000));
      await db.prepare('INSERT INTO survey_votes(survey_id,user_id,answers_json) VALUES(?,?,?)')
        .run(surveyId, anonymous ? null : req.user.id, JSON.stringify(answers));
      // Per-user points and audit rows would create a second, time-correlated identity trail.
      if (!anonymous) {
        await addPoints(req.user.id, 'Udział w ankiecie', pointsAwarded);
        await logAudit(req.user.id, 'voted', 'survey', surveyId, { anonymous: false });
      }
    }).immediate();
  } catch(err) {
    if(isConstraintError(err)) return res.status(409).json({message:'W tej ankiecie możesz zagłosować tylko raz.'});
    throw err;
  }
  res.json({ok:true,message:anonymous ? 'Głos zapisany. Ta anonimowa ankieta nie przyznaje punktów indywidualnych.' : `Głos oddany. +${pointsAwarded} pkt`,pointsAwarded});
});
app.post('/api/student/register', auth, requirePermission('student:participate'), sameOrigin, writeLimiter, async (req,res)=>{
  const eventId=Number(req.body?.eventId), event=await db.prepare('SELECT * FROM events WHERE id=?').get(eventId);if(!event||event.status!=='open'||Number(event.archived)===1)return res.status(409).json({message:'Zapisy na to wydarzenie są zamknięte.'});
  try { await db.transaction(async () => {
    await db.lockEventCapacity(eventId);
    // Read the authoritative state only after acquiring the lock: an admin may have closed signups meanwhile.
    const lockedEvent = await db.prepare('SELECT * FROM events WHERE id=?').get(eventId);
    if (!lockedEvent || lockedEvent.status !== 'open' || Number(lockedEvent.archived) === 1) throw new Error('EVENT_CLOSED');
    const count = Number((await db.prepare('SELECT COUNT(*) AS n FROM event_registrations WHERE event_id=?').get(eventId)).n);
    if (count >= Number(lockedEvent.capacity)) throw new Error('Brak wolnych miejsc na to wydarzenie.');
    await db.prepare('INSERT INTO event_registrations(event_id,user_id) VALUES(?,?)').run(eventId,req.user.id);
    await addPoints(req.user.id,'Zapis na wydarzenie',3);
    await logAudit(req.user.id,'registered','event',eventId);
  }).immediate();}
  catch(err) {
    if (isConstraintError(err)) return res.status(409).json({message:'Jesteś już zapisany na to wydarzenie.'});
    if (err.message === 'EVENT_CLOSED') return res.status(409).json({message:'Zapisy na to wydarzenie są zamknięte.'});
    if (err.message === 'Brak wolnych miejsc na to wydarzenie.') return res.status(409).json({message:err.message});
    throw err;
  }
  res.json({ok:true,message:'Zapisano na wydarzenie. +3 pkt',pointsAwarded:3});
});
app.post('/api/student/event-feedback', auth, requirePermission('student:participate'), sameOrigin, writeLimiter, async (req,res)=>{
  const eventId=Number(req.body?.eventId),rating=bodyInt(req.body?.rating,1,5,0),note=bodyText(req.body?.note,2000);
  const event=await db.prepare('SELECT * FROM events WHERE id=?').get(eventId);
  if(!event||!event.feedback_enabled||Number(event.archived)===1)return res.status(409).json({message:'Formularz opinii tego wydarzenia nie jest otwarty.'});
  if(!rating)return res.status(400).json({message:'Wybierz ocenę od 1 do 5.'});
  try {
    await db.transaction(async () => {
      const registration = await db.prepare('SELECT 1 AS ok FROM event_registrations WHERE event_id=? AND user_id=?').get(eventId,req.user.id);
      if (!registration) throw new Error('EVENT_REGISTRATION_REQUIRED');
      await db.prepare('INSERT INTO event_feedback(event_id,user_id,rating,note) VALUES(?,?,?,?)').run(eventId,req.user.id,rating,note);
      await addPoints(req.user.id,'Opinia po wydarzeniu',2);
      await logAudit(req.user.id,'submitted_event_feedback','event',eventId);
    }).immediate();
  } catch(err) {
    if (err.message === 'EVENT_REGISTRATION_REQUIRED') return res.status(403).json({message:'Opinię może wysłać wyłącznie uczeń zapisany na to wydarzenie.'});
    if (isConstraintError(err)) return res.status(409).json({message:'Opinia do tego wydarzenia została już wysłana.'});
    throw err;
  }
  res.json({ok:true,message:'Opinia wysłana. +2 pkt',pointsAwarded:2});
});
app.post('/api/student/ideas', auth, requirePermission('student:participate'), sameOrigin, writeLimiter, async (req,res)=>{
  const title=bodyText(req.body?.title,120),description=bodyText(req.body?.description,2000),category=bodyText(req.body?.category,60)||'Inne';if(title.length<3||description.length<5)return res.status(400).json({message:'Wpisz tytuł i opis pomysłu.'});
  const info=await db.prepare('INSERT INTO ideas(title,description,category,status,council_reply,user_id) VALUES(?,?,?,\'Analizujemy\',\'Pomysł został przesłany do samorządu.\',?)').run(title,description,category,req.user.id);await addPoints(req.user.id,'Zgłoszenie pomysłu',2);await logAudit(req.user.id,'created','idea',info.lastInsertRowid);res.status(201).json({ok:true,message:'Pomysł zgłoszony. +2 pkt',pointsAwarded:2});
});
app.post('/api/student/ideas/:id/support', auth, requirePermission('student:participate'), sameOrigin, writeLimiter, async (req,res)=>{
  const id=Number(req.params.id),idea=await db.prepare('SELECT user_id,archived FROM ideas WHERE id=?').get(id);if(!idea||Number(idea.archived)===1)return res.status(404).json({message:'Nie znaleziono pomysłu.'});if(idea.user_id===req.user.id)return res.status(409).json({message:'Nie możesz poprzeć własnego pomysłu.'});
  try{await db.prepare('INSERT INTO idea_supports(idea_id,user_id) VALUES(?,?)').run(id,req.user.id);}catch(err){if(isConstraintError(err))return res.status(409).json({message:'Ten pomysł został już przez Ciebie poparty.'});throw err;}
  await logAudit(req.user.id,'supported','idea',id);res.json({ok:true,message:'Dziękujemy za poparcie pomysłu.'});
});
app.post('/api/student/feedback/:id/submit', auth, requirePermission('student:participate'), sameOrigin, writeLimiter, async (req,res)=>{
  const formId=Number(req.params.id),form=await db.prepare('SELECT * FROM feedback_forms WHERE id=?').get(formId);if(!form||form.status!=='active'||Number(form.archived)===1)return res.status(409).json({message:'Ten formularz opinii nie jest już otwarty.'});
  const answers=Array.isArray(req.body?.answers)?req.body.answers:[],questions=jparse(form.questions_json,[]);
  if(!answers.length||!answers.some(a=>bodyText(a.answer,2000)))return res.status(400).json({message:'Uzupełnij przynajmniej jedną odpowiedź.'});
  if(answers.some(a=>!questions.some(q=>String(q.id)===String(a.questionId))))return res.status(400).json({message:'Nieprawidłowa odpowiedź w formularzu.'});
  for(const q of questions){const answer=answers.find(a=>String(a.questionId)===String(q.id))?.answer||'';if(q.required&&!bodyText(answer,2000))return res.status(400).json({message:`Uzupełnij pytanie: ${q.label}`});if(answer&&q.type==='single'&&!q.options.includes(answer))return res.status(400).json({message:'Wybrana opcja nie należy do formularza.'});if(answer&&q.type==='rating'&&!['1','2','3','4','5'].includes(String(answer)))return res.status(400).json({message:'Ocena musi mieścić się w skali 1–5.'});}
  const rating=Number(answers.find(a=>['1','2','3','4','5'].includes(String(a.answer)))?.answer)||null;
  const anonymous = !!form.anonymous;
  const pointsAwarded = anonymous ? 0 : Number(form.points) || 0;
  try {
    await db.transaction(async () => {
      // Keep the one-submission guard separate, without a precise timestamp in anonymous mode.
      await db.prepare('INSERT INTO feedback_submission_marks(form_id,user_id,created_at) VALUES(?,?,?)')
        .run(formId, req.user.id, anonymous ? 0 : Math.floor(Date.now() / 1000));
      await db.prepare('INSERT INTO feedback_responses(form_id,user_id,rating,answers_json) VALUES(?,?,?,?)')
        .run(formId, anonymous ? null : req.user.id, rating, JSON.stringify(answers));
      if (!anonymous) {
        await addPoints(req.user.id, 'Przekazanie odpowiedzi zwrotnej', pointsAwarded);
        await logAudit(req.user.id, 'submitted', 'feedback', formId, { anonymous: false });
      }
    }).immediate();
  } catch(err) {
    if(isConstraintError(err)) return res.status(409).json({message:'Ten formularz został już przez Ciebie wypełniony.'});
    throw err;
  }
  res.json({ok:true,message:anonymous ? 'Odpowiedzi zapisane. Ten anonimowy formularz nie przyznaje punktów indywidualnych.' : `Odpowiedzi wysłane. +${pointsAwarded} pkt`,pointsAwarded});
});

app.get('*', async (req,res,next) => { if (req.path.startsWith('/api/')) return res.status(404).json({message:'Nie znaleziono endpointu.'}); res.sendFile(path.join(__dirname,'public','index.html')); });
app.use((err, _req, res, _next) => { console.error(err); res.status(500).json({message:'Wystąpił błąd serwera. Spróbuj ponownie.'}); });

async function rotateAdministratorCredentialsOnce() {
  const rotationId = String(process.env.ADMIN_CREDENTIALS_RESET_ID || '').trim();
  if (!rotationId) return false;
  if (!/^[A-Za-z0-9._:-]{8,100}$/.test(rotationId)) {
    console.error('[admin.credentials] Nieprawidłowy ADMIN_CREDENTIALS_RESET_ID; nie zmieniono konta.');
    return false;
  }
  const admins = await db.prepare("SELECT id, credential_rotation_id FROM users WHERE role='admin' ORDER BY id").all();
  if (admins.length !== 1) {
    console.error('[admin.credentials] Jednorazowy reset wymaga dokładnie jednego konta administratora; nie zmieniono żadnego konta.');
    return false;
  }
  const admin = admins[0];
  if (admin.credential_rotation_id === rotationId) {
    console.log('[admin.credentials] Ta jednorazowa aktualizacja została już zastosowana.');
    return true;
  }
  const configuredPassword = String(process.env.BOOTSTRAP_ADMIN_PASSWORD || '').trim();
  const legacyPin = String(process.env.BOOTSTRAP_ADMIN_PIN || '').trim();
  const credential = configuredPassword || legacyPin;
  const email = normEmail(process.env.BOOTSTRAP_ADMIN_EMAIL);
  const validCredential = configuredPassword
    ? credential.length >= 12 && credential.length <= 128
    : /^\d{6,12}$/.test(legacyPin);
  if (!validCredential || !validEmail(email)) {
    console.error('[admin.credentials] Do jednorazowego resetu wymagane są BOOTSTRAP_ADMIN_PASSWORD (12–128 znaków) lub zgodny wstecz BOOTSTRAP_ADMIN_PIN (6–12 cyfr) oraz BOOTSTRAP_ADMIN_EMAIL; nie zmieniono konta.');
    return false;
  }
  const credentialHash = await hashCredential(credential, 12);
  try {
    await db.transaction(async () => {
      await db.prepare("UPDATE users SET email=?, pin_hash=?, failed_attempts=0, locked_until=NULL, credential_rotation_id=? WHERE id=? AND role='admin'")
        .run(email, credentialHash, rotationId, admin.id);
      await db.prepare('DELETE FROM sessions WHERE user_id=?').run(admin.id);
      await logAudit(admin.id, 'admin_credentials_rotated', 'admin_account', admin.id);
    }).immediate();
    console.log('[admin.credentials] Jednorazowo zaktualizowano e-mail i hasło administratora; sesje zostały unieważnione.');
    return true;
  } catch (err) {
    console.error('[admin.credentials] Nie udało się wykonać jednorazowego resetu:', err && err.message ? err.message : 'błąd bazy danych');
    return false;
  }
}

async function ensureBootstrapAdministrator() {
  const count = Number((await db.prepare("SELECT COUNT(*) AS n FROM users WHERE role='admin'").get()).n);
  if (count > 0) return true;
  const code = `ADM-${crypto.randomBytes(12).toString('hex').toUpperCase()}`;
  const configuredPassword = String(process.env.BOOTSTRAP_ADMIN_PASSWORD || '').trim();
  const legacyPin = String(process.env.BOOTSTRAP_ADMIN_PIN || '').trim();
  let credentialHash = String(process.env.BOOTSTRAP_ADMIN_PIN_HASH || '').trim();
  const email = normEmail(process.env.BOOTSTRAP_ADMIN_EMAIL);
  const displayName = bodyText(process.env.BOOTSTRAP_ADMIN_NAME || 'Administrator SLO7', 120) || 'Administrator SLO7';
  // Prefer a new unique password. Legacy PIN and bcrypt hash variables remain supported for existing deployments.
  if (configuredPassword) {
    if (configuredPassword.length < 12 || configuredPassword.length > 128) {
      console.error('Nie utworzono początkowego administratora: BOOTSTRAP_ADMIN_PASSWORD musi mieć 12–128 znaków.');
      return false;
    }
    credentialHash = await hashCredential(configuredPassword, 12);
  } else if (legacyPin) {
    if (!/^\d{6,12}$/.test(legacyPin)) {
      console.error('Nie utworzono początkowego administratora: BOOTSTRAP_ADMIN_PIN musi mieć 6–12 cyfr.');
      return false;
    }
    credentialHash = await hashCredential(legacyPin, 12);
  }
  if (!/^ADM-[A-F0-9]{24}$/.test(code) || !/^\$2[ab]\$12\$[./A-Za-z0-9]{53}$/.test(credentialHash) || !validEmail(email)) {
    console.error('Nie utworzono początkowego administratora: sprawdź BOOTSTRAP_ADMIN_PASSWORD (12–128 znaków) i BOOTSTRAP_ADMIN_EMAIL.');
    return false;
  }
  if (await db.prepare('SELECT id FROM users WHERE login_code=?').get(code)) {
    console.error('Nie utworzono początkowego administratora: kod logowania jest już zajęty.');
    return false;
  }
  try {
    await db.prepare("INSERT INTO users(display_name,role,class_name,email,login_code,pin_hash) VALUES(?,'admin',NULL,?,?,?)")
      .run(displayName, email, code, credentialHash);
    console.log('Utworzono początkowe konto administratora z konfiguracji wdrożenia.');
    return true;
  } catch (err) {
    console.error('Nie udało się utworzyć początkowego administratora:', err.message);
    return false;
  }
}

async function startServer() {
  await db.init();
  shutdownRequested = false;
  console.info(`[recovery.mail] configured: ${recoveryConfigured() ? 'yes' : 'no'}`);
  await ensureBootstrapAdministrator();
  await rotateAdministratorCredentialsOnce();
  const admins = Number((await db.prepare("SELECT COUNT(*) AS n FROM users WHERE role='admin'").get()).n);
  if (!admins) console.log('Brak administratora. Uruchom: npm run setup-admin');

  const backgroundTimers = [];
  const backgroundTasks = new Set();
  const scheduleBackgroundTask = (task, label) => {
    if (shutdownRequested) return;
    let taskPromise;
    taskPromise = Promise.resolve()
      .then(task)
      .catch((err) => {
        const message = err && err.message ? String(err.message).slice(0, 120) : 'unknown error';
        console.error(`[background] ${label} failed: ${message}`);
      })
      .finally(() => backgroundTasks.delete(taskPromise));
    backgroundTasks.add(taskPromise);
    return taskPromise;
  };
  const cleanupExpiredJobs = () => scheduleBackgroundTask(async () => {
    await expireStaleRecoveryMailJobs();
    await expireStalePinRecoveryMailJobs();
  }, 'recovery queue cleanup');
  const scheduleRecoveryWorkers = () => {
    scheduleBackgroundTask(processRecoveryMailQueue, 'admin recovery mail worker');
    scheduleBackgroundTask(processPinRecoveryMailQueue, 'student PIN recovery mail worker');
  };

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(process.env.NODE_ENV === 'production' ? `Głos Uczniów nasłuchuje na porcie ${PORT}.` : `Głos Uczniów działa na http://localhost:${PORT}`);
  });
  setImmediate(() => {
    cleanupExpiredJobs();
    if (recoveryConfigured()) scheduleRecoveryWorkers();
  });

  const pinRecoveryCleanupTimer = setInterval(cleanupExpiredJobs, 60000);
  backgroundTimers.push(pinRecoveryCleanupTimer);
  pinRecoveryCleanupTimer.unref?.();

  if (recoveryConfigured()) {
    const recoveryWorkerTimer = setInterval(scheduleRecoveryWorkers, 2000);
    backgroundTimers.push(recoveryWorkerTimer);
    recoveryWorkerTimer.unref?.();
    console.info('[recovery.queue] SMTP workers started.');
  }

  let shutdownPromise = null;
  server.shutdown = (signal = 'SIGTERM') => {
    if (shutdownPromise) return shutdownPromise;
    shutdownRequested = true;
    for (const timer of backgroundTimers) clearInterval(timer);
    console.info(`[shutdown] draining requests and background workers (${signal}).`);

    shutdownPromise = (async () => {
      server.closeIdleConnections?.();
      const forceCloseTimer = setTimeout(() => {
        console.error('[shutdown] force-closing remaining HTTP connections after 15 seconds.');
        server.closeAllConnections?.();
      }, 15000);
      forceCloseTimer.unref?.();

      try {
        if (server.listening) {
          await new Promise((resolve, reject) => {
            server.close((error) => error ? reject(error) : resolve());
          });
        }
        while (backgroundTasks.size > 0) {
          await Promise.allSettled([...backgroundTasks]);
        }
        await db.close();
      } finally {
        clearTimeout(forceCloseTimer);
      }
      console.info(`[shutdown] graceful shutdown complete (${signal}).`);
    })();
    return shutdownPromise;
  };

  return server;
}

if (require.main === module) {
  startServer().then((server) => {
    const handleSignal = (signal) => {
      server.shutdown(signal).catch((err) => {
        const message = err && err.message ? String(err.message).slice(0, 200) : 'unknown error';
        console.error(`[shutdown] graceful shutdown failed: ${message}`);
        process.exitCode = 1;
      });
    };
    process.once('SIGTERM', () => handleSignal('SIGTERM'));
    process.once('SIGINT', () => handleSignal('SIGINT'));
  }).catch(async (err) => {
    console.error('[startup] Nie udało się uruchomić aplikacji:', err.message);
    await db.close().catch(() => {});
    process.exit(1);
  });
}

module.exports = { app, startServer, processRecoveryMailQueue, processPinRecoveryMailQueue, expireStalePinRecoveryMailJobs, expireStaleRecoveryMailJobs };
