'use strict';

process.env.NODE_ENV = 'test';
process.env.APP_SECRET = 'sqlite-manual-recovery-test-secret-32-characters';
process.env.APP_BASE_URL = 'http://127.0.0.1';
process.env.SMTP_HOST = '127.0.0.1';
process.env.SMTP_PORT = '1';
process.env.SMTP_SECURE = 'false';
process.env.SMTP_USER = 'smtp-test-user';
process.env.SMTP_PASS = 'smtp-test-password';
process.env.MAIL_FROM = 'Głos Uczniów SLO7 <test@example.test>';
process.env.PIN_RECOVERY_MAIL_BATCH_SIZE = '10';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const { test } = require('node:test');
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'glos-pin-recovery-'));
process.env.DB_PATH = path.join(tempDir, 'manual-recovery.sqlite');

const db = require('../db');
const { app, processPinRecoveryMailQueue, expireStalePinRecoveryMailJobs } = require('../server');

test('SQLite: manual PIN recovery, SMTP queue, limited session, 72h expiry and cancellation', async () => {
  await db.init();
  let httpServer;
  try {
    const pinHash = bcrypt.hashSync('123456', 4);
    const adminId = (await db.prepare(
      "INSERT INTO users(display_name,role,class_name,email,login_code,pin_hash) VALUES(?,'admin',NULL,?,?,?)"
    ).run('Administrator Testowy', 'admin@example.test', 'ADM-SQLITE-001', pinHash)).lastInsertRowid;
    const studentId = (await db.prepare(
      "INSERT INTO users(display_name,role,class_name,email,login_code,pin_hash,registration_completed_at) VALUES(?,'student',?,?,?,?,?)"
    ).run('Anna Kowalska', '2A', 'anna@example.test', 'STU-SQLITE-001', pinHash, Math.floor(Date.now() / 1000))).lastInsertRowid;

    httpServer = app.listen(0, '127.0.0.1');
    await new Promise((resolve, reject) => {
      httpServer.once('listening', resolve);
      httpServer.once('error', reject);
    });
    const base = 'http://127.0.0.1:' + httpServer.address().port;
    async function request(url, options) {
      options = options || {};
      const headers = { Origin: base };
      if (options.body !== undefined) headers['Content-Type'] = 'application/json';
      if (options.cookie) headers.Cookie = options.cookie;
      const response = await fetch(base + url, {
        method: options.method || 'GET',
        headers,
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
      });
      const raw = await response.text();
      let data = {};
      try { data = raw ? JSON.parse(raw) : {}; } catch (_) {}
      return { response, data };
    }

    const adminLogin = await request('/api/login', {
      method: 'POST',
      body: { role: 'admin', email: 'admin@example.test', password: '123456' },
    });
    assert.equal(adminLogin.response.status, 200);
    const adminCookie = adminLogin.response.headers.get('set-cookie').split(';', 1)[0];

    const studentRequest = await request('/api/recovery/manual-pin-request', {
      method: 'POST',
      body: { firstName: 'Anna', lastName: 'Kowalska', className: '2A', email: 'attacker@example.test' },
    });
    assert.equal(studentRequest.response.status, 200);
    assert.match(studentRequest.data.message, /zgłoszenie zostanie przekazane administratorowi/);
    const recovery = await db.prepare('SELECT id,status,match_status FROM pin_recovery_requests WHERE user_id=?').get(studentId);
    assert.equal(recovery.status, 'pending');
    assert.equal(recovery.match_status, 'matched');

    const studentLogin = await request('/api/login', {
      method: 'POST', body: { role: 'student', identifier: 'STU-SQLITE-001', pin: '123456' },
    });
    const studentCookie = studentLogin.response.headers.get('set-cookie').split(';', 1)[0];
    const studentCannotList = await request('/api/admin/pin-recovery', { cookie: studentCookie });
    assert.equal(studentCannotList.response.status, 403);

    const approved = await request('/api/admin/pin-recovery/' + recovery.id + '/approve', {
      method: 'POST', cookie: adminCookie, body: {},
    });
    assert.equal(approved.response.status, 200);
    const queued = await db.prepare("SELECT recipient_email,pin_ciphertext,pin_hash,status FROM pin_recovery_mail_queue WHERE request_id=? AND mail_type='student_temporary_pin'").get(recovery.id);
    assert.equal(queued.recipient_email, 'anna@example.test');
    assert.equal(queued.status, 'queued');
    assert.ok(queued.pin_ciphertext);
    assert.notEqual(queued.pin_ciphertext, queued.pin_hash);

    const messages = [];
    await processPinRecoveryMailQueue(async (message) => {
      messages.push(message);
      return { accepted: [message.to], rejected: [] };
    });
    const studentMessage = messages.find((message) => message.to === 'anna@example.test');
    assert.ok(studentMessage);
    assert.match(studentMessage.text, /potwierdzenia przyjęcia tej wiadomości przez serwer SMTP/);
    const temporaryPin = studentMessage.text.match(/Tymczasowy PIN:\s*(\d{12})/) && studentMessage.text.match(/Tymczasowy PIN:\s*(\d{12})/)[1];
    assert.match(temporaryPin || '', /^\d{12}$/);
    const credential = await db.prepare('SELECT status,sent_at_ms,expires_at_ms FROM pin_recovery_credentials WHERE user_id=?').get(studentId);
    assert.equal(credential.status, 'active');
    assert.equal(Number(credential.expires_at_ms), Number(credential.sent_at_ms) + 72 * 60 * 60 * 1000);

    const simultaneousTemporaryLogins = await Promise.all([0, 1].map(() => request('/api/login', {
      method: 'POST', body: { role: 'student', identifier: 'STU-SQLITE-001', pin: temporaryPin },
    })));
    assert.deepEqual(simultaneousTemporaryLogins.map((result) => result.response.status).sort(), [200, 401],
      'Równoczesne próby muszą atomowo dopuścić tylko jedno użycie tymczasowego PIN-u.');
    const temporaryLogin = simultaneousTemporaryLogins.find((result) => result.response.status === 200);
    assert.equal(temporaryLogin.response.status, 200);
    assert.equal(temporaryLogin.data.mustChangePin, true);
    const temporaryCookie = temporaryLogin.response.headers.get('set-cookie').split(';', 1)[0];
    const claimedCredential = await db.prepare('SELECT status,login_used_at_ms FROM pin_recovery_credentials WHERE user_id=?').get(studentId);
    assert.equal(claimedCredential.status, 'active');
    assert.ok(Number(claimedCredential.login_used_at_ms) > 0, 'Pierwsze logowanie musi atomowo oznaczyć PIN jako wykorzystany.');
    const blockedState = await request('/api/state', { cookie: temporaryCookie });
    assert.equal(blockedState.response.status, 403);
    assert.equal(blockedState.data.code, 'PIN_CHANGE_REQUIRED');

    const changed = await request('/api/recovery/temporary-pin/change', {
      method: 'POST', cookie: temporaryCookie, body: { pin: '654321', confirmPin: '654321' },
    });
    assert.equal(changed.response.status, 200);
    assert.equal((await db.prepare('SELECT status FROM pin_recovery_credentials WHERE user_id=?').get(studentId)).status, 'used');
    const unlockedState = await request('/api/state', { cookie: temporaryCookie });
    assert.equal(unlockedState.response.status, 200);
    const oldTemporaryPin = await request('/api/login', {
      method: 'POST', body: { role: 'student', identifier: 'STU-SQLITE-001', pin: temporaryPin },
    });
    assert.equal(oldTemporaryPin.response.status, 401);
    const newPersonalPin = await request('/api/login', {
      method: 'POST', body: { role: 'student', identifier: 'STU-SQLITE-001', pin: '654321' },
    });
    assert.equal(newPersonalPin.response.status, 200);
    assert.equal(newPersonalPin.data.mustChangePin, false);

    // Check that an expired temporary PIN is denied and marked expired by login.
    const expiryStudent = (await db.prepare(
      "INSERT INTO users(display_name,role,class_name,email,login_code,pin_hash,registration_completed_at) VALUES(?,'student',?,?,?,?,?)"
    ).run('Piotr Wygasły', '2B', 'expiry@example.test', 'STU-SQLITE-EXP', pinHash, Math.floor(Date.now() / 1000))).lastInsertRowid;
    await request('/api/recovery/manual-pin-request', {
      method: 'POST', body: { firstName: 'Piotr', lastName: 'Wygasły', className: '2B' },
    });
    const expiryRequest = await db.prepare('SELECT id FROM pin_recovery_requests WHERE user_id=? ORDER BY id DESC LIMIT 1').get(expiryStudent);
    const expiryApproval = await request('/api/admin/pin-recovery/' + expiryRequest.id + '/approve', {
      method: 'POST', cookie: adminCookie, body: {},
    });
    assert.equal(expiryApproval.response.status, 200);
    const expiryMessages = [];
    await processPinRecoveryMailQueue(async (message) => {
      expiryMessages.push(message);
      return { accepted: [message.to], rejected: [] };
    });
    const expiryMail = expiryMessages.find((message) => message.to === 'expiry@example.test');
    const expiryPin = expiryMail.text.match(/Tymczasowy PIN:\s*(\d{12})/)[1];
    await db.prepare('UPDATE pin_recovery_credentials SET expires_at_ms=? WHERE user_id=?').run(Date.now() - 1, expiryStudent);
    const expiredLogin = await request('/api/login', {
      method: 'POST', body: { role: 'student', identifier: 'STU-SQLITE-EXP', pin: expiryPin },
    });
    assert.equal(expiredLogin.response.status, 401);
    assert.equal((await db.prepare('SELECT status FROM pin_recovery_credentials WHERE user_id=?').get(expiryStudent)).status, 'expired');

    // A previously delivered temporary PIN stays invalid when a new message is pending.
    await db.prepare('UPDATE pin_recovery_requests SET created_at_ms=? WHERE user_id=?')
      .run(Date.now() - 24 * 60 * 60 * 1000 - 1, expiryStudent);
    await request('/api/recovery/manual-pin-request', {
      method: 'POST', body: { firstName: 'Piotr', lastName: 'Wygasły', className: '2B' },
    });
    const expiryRetryRequest = await db.prepare('SELECT id FROM pin_recovery_requests WHERE user_id=? ORDER BY id DESC LIMIT 1').get(expiryStudent);
    const expiryRetryApproval = await request('/api/admin/pin-recovery/' + expiryRetryRequest.id + '/approve', {
      method: 'POST', cookie: adminCookie, body: {},
    });
    assert.equal(expiryRetryApproval.response.status, 200);
    const expiryRetryCredential = await db.prepare('SELECT status,prior_pin_was_temporary FROM pin_recovery_credentials WHERE user_id=?').get(expiryStudent);
    assert.equal(expiryRetryCredential.status, 'pending_delivery');
    assert.equal(Number(expiryRetryCredential.prior_pin_was_temporary), 1);
    const oldExpiredPinDuringRetry = await request('/api/login', {
      method: 'POST', body: { role: 'student', identifier: 'STU-SQLITE-EXP', pin: expiryPin },
    });
    assert.equal(oldExpiredPinDuringRetry.response.status, 401);

    // Expired queued mail must not retain encrypted PIN material, even if SMTP is currently unavailable.
    const cleanupRequest = (await db.prepare("INSERT INTO pin_recovery_requests(user_id,first_name,last_name,class_name,match_status,status,created_at_ms) VALUES(?,?,?,?, 'matched','queued',?)")
      .run(expiryStudent, 'Piotr', 'Wygasły', '2B', Date.now())).lastInsertRowid;
    await db.prepare("UPDATE pin_recovery_credentials SET request_id=?,status='pending_delivery',updated_at_ms=? WHERE user_id=?")
      .run(cleanupRequest, Date.now(), expiryStudent);
    const cleanupJob = (await db.prepare("INSERT INTO pin_recovery_mail_queue(request_id,user_id,recipient_email,base_url,mail_type,pin_ciphertext,pin_iv,pin_tag,pin_hash,available_at_ms,expires_at_ms,created_at_ms) VALUES(?,?,?,'http://127.0.0.1','student_temporary_pin','cipher','iv','tag','hash',?,?,?)")
      .run(cleanupRequest, expiryStudent, 'expiry@example.test', Date.now() - 1000, Date.now() - 1, Date.now() - 1000)).lastInsertRowid;
    assert.equal(await expireStalePinRecoveryMailJobs(Date.now()), 1);
    const expiredJob = await db.prepare('SELECT status,pin_ciphertext,pin_iv,pin_tag,pin_hash FROM pin_recovery_mail_queue WHERE id=?').get(cleanupJob);
    assert.equal(expiredJob.status, 'failed');
    assert.equal(expiredJob.pin_ciphertext, null);
    assert.equal(expiredJob.pin_hash, null);
    assert.equal((await db.prepare('SELECT status FROM pin_recovery_credentials WHERE user_id=?').get(expiryStudent)).status, 'failed');

    // SMTP rejection must not activate or replace the student's current PIN.
    const rejectedStudent = (await db.prepare(
      "INSERT INTO users(display_name,role,class_name,email,login_code,pin_hash,registration_completed_at) VALUES(?,'student',?,?,?,?,?)"
    ).run('Marta Odrzucona', '2C', 'marta.rejected@example.test', 'STU-SQLITE-REJ', pinHash, Math.floor(Date.now() / 1000))).lastInsertRowid;
    await request('/api/recovery/manual-pin-request', {
      method: 'POST', body: { firstName: 'Marta', lastName: 'Odrzucona', className: '2C' },
    });
    const rejectedRequest = await db.prepare('SELECT id FROM pin_recovery_requests WHERE user_id=? ORDER BY id DESC LIMIT 1').get(rejectedStudent);
    const rejectedApproval = await request('/api/admin/pin-recovery/' + rejectedRequest.id + '/approve', {
      method: 'POST', cookie: adminCookie, body: {},
    });
    assert.equal(rejectedApproval.response.status, 200);
    await processPinRecoveryMailQueue(async (message) => ({ accepted: [], rejected: [message.to] }));
    const rejectedQueue = await db.prepare("SELECT status,pin_ciphertext,pin_hash,attempts FROM pin_recovery_mail_queue WHERE request_id=? AND mail_type='student_temporary_pin'").get(rejectedRequest.id);
    assert.equal(rejectedQueue.status, 'queued', 'Odrzucony odbiorca powinien uruchomić bezpieczne ponowienie.');
    assert.ok(rejectedQueue.pin_ciphertext && rejectedQueue.pin_hash, 'PIN musi pozostać zaszyfrowany do ponowienia.');
    assert.equal(Number(rejectedQueue.attempts), 1);
    assert.equal((await db.prepare('SELECT status FROM pin_recovery_credentials WHERE user_id=?').get(rejectedStudent)).status, 'pending_delivery');
    const beforeDelivery = await db.prepare('SELECT pin_hash FROM users WHERE id=?').get(rejectedStudent);
    assert.equal(bcrypt.compareSync('123456', beforeDelivery.pin_hash), true, 'Niezaakceptowana wiadomość nie może zmienić PIN-u konta.');
    await db.prepare("UPDATE pin_recovery_mail_queue SET available_at_ms=? WHERE request_id=? AND mail_type='student_temporary_pin'")
      .run(Date.now() - 1, rejectedRequest.id);
    await processPinRecoveryMailQueue(async (message) => ({ accepted: [message.to], rejected: [] }));
    const acceptedQueue = await db.prepare("SELECT status,pin_ciphertext,pin_hash FROM pin_recovery_mail_queue WHERE request_id=? AND mail_type='student_temporary_pin'").get(rejectedRequest.id);
    assert.equal(acceptedQueue.status, 'sent');
    assert.equal(acceptedQueue.pin_ciphertext, null);
    assert.equal(acceptedQueue.pin_hash, null);
    assert.equal((await db.prepare('SELECT status FROM pin_recovery_credentials WHERE user_id=?').get(rejectedStudent)).status, 'active');

    // Permanent SMTP failure must preserve a student's previous, non-temporary PIN.
    const failedStudent = (await db.prepare(
      "INSERT INTO users(display_name,role,class_name,email,login_code,pin_hash,registration_completed_at) VALUES(?,'student',?,?,?,?,?)"
    ).run('Tomasz Awaria', '2D', 'tomasz.awaria@example.test', 'STU-SQLITE-FAIL', pinHash, Math.floor(Date.now() / 1000))).lastInsertRowid;
    await request('/api/recovery/manual-pin-request', {
      method: 'POST', body: { firstName: 'Tomasz', lastName: 'Awaria', className: '2D' },
    });
    const failedRequest = await db.prepare('SELECT id FROM pin_recovery_requests WHERE user_id=? ORDER BY id DESC LIMIT 1').get(failedStudent);
    const failedApproval = await request('/api/admin/pin-recovery/' + failedRequest.id + '/approve', {
      method: 'POST', cookie: adminCookie, body: {},
    });
    assert.equal(failedApproval.response.status, 200);
    for (let attempt = 0; attempt < 6; attempt += 1) {
      await db.prepare("UPDATE pin_recovery_mail_queue SET available_at_ms=? WHERE request_id=? AND mail_type='student_temporary_pin'")
        .run(Date.now() - 1, failedRequest.id);
      await processPinRecoveryMailQueue(async (message) => ({ accepted: [], rejected: [message.to] }));
    }
    const terminalQueue = await db.prepare("SELECT status,attempts FROM pin_recovery_mail_queue WHERE request_id=? AND mail_type='student_temporary_pin'").get(failedRequest.id);
    assert.equal(terminalQueue.status, 'failed');
    assert.equal(Number(terminalQueue.attempts), 6);
    const failedCredential = await db.prepare('SELECT status,prior_pin_was_temporary FROM pin_recovery_credentials WHERE user_id=?').get(failedStudent);
    assert.equal(failedCredential.status, 'failed');
    assert.equal(Number(failedCredential.prior_pin_was_temporary), 0);
    const originalPinAfterFailure = await request('/api/login', {
      method: 'POST', body: { role: 'student', identifier: 'STU-SQLITE-FAIL', pin: '123456' },
    });
    assert.equal(originalPinAfterFailure.response.status, 200,
      'SMTP failure before acceptance must not lock out the student\'s existing PIN.');

    // A retry after failure must keep that original PIN valid while mail is pending.
    await db.prepare('UPDATE pin_recovery_requests SET created_at_ms=? WHERE user_id=?')
      .run(Date.now() - 24 * 60 * 60 * 1000 - 1, failedStudent);
    await request('/api/recovery/manual-pin-request', {
      method: 'POST', body: { firstName: 'Tomasz', lastName: 'Awaria', className: '2D' },
    });
    const retryRequest = await db.prepare('SELECT id FROM pin_recovery_requests WHERE user_id=? ORDER BY id DESC LIMIT 1').get(failedStudent);
    const retryApproval = await request('/api/admin/pin-recovery/' + retryRequest.id + '/approve', {
      method: 'POST', cookie: adminCookie, body: {},
    });
    assert.equal(retryApproval.response.status, 200);
    const retryCredential = await db.prepare('SELECT status,prior_pin_was_temporary FROM pin_recovery_credentials WHERE user_id=?').get(failedStudent);
    assert.equal(retryCredential.status, 'pending_delivery');
    assert.equal(Number(retryCredential.prior_pin_was_temporary), 0);
    const originalPinDuringRetry = await request('/api/login', {
      method: 'POST', body: { role: 'student', identifier: 'STU-SQLITE-FAIL', pin: '123456' },
    });
    assert.equal(originalPinDuringRetry.response.status, 200);

    // Cancelling before SMTP acceptance also leaves the previous regular PIN usable.
    const cancelled = await request('/api/admin/pin-recovery/' + retryRequest.id + '/cancel', {
      method: 'POST', cookie: adminCookie, body: {},
    });
    assert.equal(cancelled.response.status, 200);
    const originalPinAfterCancel = await request('/api/login', {
      method: 'POST', body: { role: 'student', identifier: 'STU-SQLITE-FAIL', pin: '123456' },
    });
    assert.equal(originalPinAfterCancel.response.status, 200);

    // Reissuing after cancellation must not misclassify the regular PIN as temporary.
    await db.prepare('UPDATE pin_recovery_requests SET created_at_ms=? WHERE user_id=?')
      .run(Date.now() - 24 * 60 * 60 * 1000 - 1, failedStudent);
    await request('/api/recovery/manual-pin-request', {
      method: 'POST', body: { firstName: 'Tomasz', lastName: 'Awaria', className: '2D' },
    });
    const afterCancelRequest = await db.prepare('SELECT id FROM pin_recovery_requests WHERE user_id=? ORDER BY id DESC LIMIT 1').get(failedStudent);
    const afterCancelApproval = await request('/api/admin/pin-recovery/' + afterCancelRequest.id + '/approve', {
      method: 'POST', cookie: adminCookie, body: {},
    });
    assert.equal(afterCancelApproval.response.status, 200);
    const afterCancelCredential = await db.prepare('SELECT status,prior_pin_was_temporary FROM pin_recovery_credentials WHERE user_id=?').get(failedStudent);
    assert.equal(afterCancelCredential.status, 'pending_delivery');
    assert.equal(Number(afterCancelCredential.prior_pin_was_temporary), 0);
    const originalPinAfterReissue = await request('/api/login', {
      method: 'POST', body: { role: 'student', identifier: 'STU-SQLITE-FAIL', pin: '123456' },
    });
    assert.equal(originalPinAfterReissue.response.status, 200);

    // Gmail 535-5.7.8 (bad app password) is a configuration failure: it must not burn the
    // 6 delivery attempts, must not activate the PIN, must not leak the PIN to logs, and the
    // job must deliver once SMTP credentials are fixed.
    const authStudent = (await db.prepare(
      "INSERT INTO users(display_name,role,class_name,email,login_code,pin_hash,registration_completed_at) VALUES(?,'student',?,?,?,?,?)"
    ).run('Ewa Uwierzytelnienie', '2E', 'ewa.auth@example.test', 'STU-SQLITE-AUTH', pinHash, Math.floor(Date.now() / 1000))).lastInsertRowid;
    await request('/api/recovery/manual-pin-request', {
      method: 'POST', body: { firstName: 'Ewa', lastName: 'Uwierzytelnienie', className: '2E' },
    });
    const authRequest = await db.prepare('SELECT id FROM pin_recovery_requests WHERE user_id=? ORDER BY id DESC LIMIT 1').get(authStudent);
    assert.equal((await request('/api/admin/pin-recovery/' + authRequest.id + '/approve', { method: 'POST', cookie: adminCookie, body: {} })).response.status, 200);
    const logged = [];
    const originalError = console.error;
    console.error = (...args) => { logged.push(args.join(' ')); };
    let authAttemptPin = null;
    try {
      for (let attempt = 0; attempt < 8; attempt += 1) {
        await db.prepare("UPDATE pin_recovery_mail_queue SET available_at_ms=? WHERE request_id=? AND mail_type='student_temporary_pin'")
          .run(Date.now() - 1, authRequest.id);
        await processPinRecoveryMailQueue(async (message) => {
          if (message.to === 'ewa.auth@example.test') authAttemptPin = message.text.match(/Tymczasowy PIN:\s*(\d{12})/)[1];
          throw Object.assign(new Error('Invalid login: 535-5.7.8 Username and Password not accepted.'), { code: 'EAUTH', responseCode: 535 });
        });
      }
    } finally {
      console.error = originalError;
    }
    const authQueue = await db.prepare("SELECT status,attempts,last_error,pin_ciphertext FROM pin_recovery_mail_queue WHERE request_id=? AND mail_type='student_temporary_pin'").get(authRequest.id);
    assert.equal(authQueue.status, 'queued', 'Błąd uwierzytelnienia SMTP nie może trwale unieważnić zgłoszenia.');
    assert.equal(authQueue.last_error, 'SMTP_AUTH_FAILED');
    assert.ok(Number(authQueue.attempts) >= 8);
    assert.ok(authQueue.pin_ciphertext);
    assert.equal((await db.prepare('SELECT status FROM pin_recovery_credentials WHERE user_id=?').get(authStudent)).status, 'pending_delivery');
    assert.equal((await request('/api/login', { method: 'POST', body: { role: 'student', identifier: 'STU-SQLITE-AUTH', pin: '123456' } })).response.status, 200);
    assert.ok(authAttemptPin && !logged.some((line) => line.includes(authAttemptPin)), 'PIN nie może trafić do logów.');
    assert.ok(logged.some((line) => line.includes('SMTP_AUTH_FAILED')));
    await db.prepare("UPDATE pin_recovery_mail_queue SET available_at_ms=? WHERE request_id=? AND mail_type='student_temporary_pin'")
      .run(Date.now() - 1, authRequest.id);
    await processPinRecoveryMailQueue(async (message) => ({ accepted: [message.to], rejected: [] }));
    const fixedCredential = await db.prepare('SELECT status,sent_at_ms,expires_at_ms FROM pin_recovery_credentials WHERE user_id=?').get(authStudent);
    assert.equal(fixedCredential.status, 'active');
    assert.equal(Number(fixedCredential.expires_at_ms) - Number(fixedCredential.sent_at_ms), 72 * 60 * 60 * 1000);
  } finally {
    if (httpServer) await new Promise((resolve) => httpServer.close(resolve));
    await db.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});
