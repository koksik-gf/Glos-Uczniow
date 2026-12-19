process.env.NODE_ENV = 'test';
const configureIsolatedTestDatabase = require('./test-database-guard');
configureIsolatedTestDatabase();
process.env.APP_SECRET = process.env.APP_SECRET || 'test-only-secret-32-characters-long';
process.env.APP_BASE_URL = 'http://localhost';
// Enable the recovery route in integration tests with a local, intentionally closed SMTP port.
// No real email is sent; the test verifies that eligible requests reserve the recovery flow.
process.env.SMTP_HOST = '127.0.0.1';
process.env.SMTP_PORT = '1';
process.env.SMTP_USER = 'integration-test';
process.env.SMTP_PASS = 'integration-test';
process.env.MAIL_FROM = 'Głos Uczniów <test@example.test>';
process.env.RECOVERY_MAIL_BATCH_SIZE = '10';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const bcrypt = require('bcryptjs');
const { test } = require('node:test');
const db = require('../db');
const { app, processRecoveryMailQueue, processPinRecoveryMailQueue } = require('../server');

test('PostgreSQL: schemat, rollback, uprawnienia, ankiety i współbieżne zapisy', async () => {
  assert.equal(db.isPostgres, true, 'Test musi działać na PostgreSQL, a nie na lokalnym SQLite.');
  await db.init();
  let httpServer;
  try {
    await db.prepare('TRUNCATE TABLE users RESTART IDENTITY CASCADE').run();

    const pinHash = bcrypt.hashSync('123456', 4);
    const adminId = (await db.prepare(
      "INSERT INTO users(display_name,role,class_name,email,login_code,pin_hash) VALUES(?,'admin',NULL,?,?,?)"
    ).run('Administrator testowy', 'admin@example.test', 'ADM-TEST-001', pinHash)).lastInsertRowid;

    const studentA = (await db.prepare(
      "INSERT INTO users(display_name,role,class_name,email,login_code,pin_hash,registration_completed_at) VALUES(?,'student',?,?,?,?,?)"
    ).run('Uczeń Testowy A', '1A', 'student-a@example.test', 'STU-TEST-001', pinHash, Math.floor(Date.now() / 1000))).lastInsertRowid;
    const studentB = (await db.prepare(
      "INSERT INTO users(display_name,role,class_name,email,login_code,pin_hash,registration_completed_at) VALUES(?,'student',?,?,?,?,?)"
    ).run('Uczeń Testowy B', '1A', 'student-b@example.test', 'STU-TEST-002', pinHash, Math.floor(Date.now() / 1000))).lastInsertRowid;
    const studentC = (await db.prepare(
      "INSERT INTO users(display_name,role,class_name,email,login_code,pin_hash) VALUES(?,'student',?,?,?,?)"
    ).run('Uczeń Do Aktywacji', '1A', null, 'STU-TEST-003', pinHash)).lastInsertRowid;
    const councilStudent = (await db.prepare(
      "INSERT INTO users(display_name,role,class_name,email,login_code,pin_hash,registration_completed_at) VALUES(?,'student',?,?,?,?,?)"
    ).run('Uczeń Samorządu Testowego', '1B', 'council@example.test', 'STU-TEST-004', pinHash, Math.floor(Date.now() / 1000))).lastInsertRowid;
    const pendingStudent = (await db.prepare(
      "INSERT INTO users(display_name,role,class_name,email,login_code,pin_hash) VALUES(?,'student',?,?,?,?)"
    ).run('Uczeń Bez Aktywacji', '1C', null, 'STU-TEST-005', pinHash)).lastInsertRowid;

    const beforeRollback = Number((await db.prepare('SELECT COUNT(*) AS n FROM ideas').get()).n);
    await assert.rejects(
      db.transaction(async () => {
        await db.prepare('INSERT INTO ideas(title,description,category,user_id) VALUES(?,?,?,?)')
          .run('Test rollback', 'Wpis ma zostać wycofany', 'Test', adminId);
        throw new Error('ROLLBACK_TEST');
      })(),
      /ROLLBACK_TEST/
    );
    const afterRollback = Number((await db.prepare('SELECT COUNT(*) AS n FROM ideas').get()).n);
    assert.equal(afterRollback, beforeRollback, 'Transakcja po błędzie musi zostać wycofana.');

    httpServer = app.listen(0, '127.0.0.1');
    await new Promise((resolve, reject) => {
      httpServer.once('listening', resolve);
      httpServer.once('error', reject);
    });
    const base = `http://127.0.0.1:${httpServer.address().port}`;

    async function request(path, { method = 'GET', body, cookie, origin = base } = {}) {
      const headers = { Origin: origin };
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      if (cookie) headers.Cookie = cookie;
      const response = await fetch(base + path, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const raw = await response.text();
      let data = {};
      try { data = raw ? JSON.parse(raw) : {}; } catch (_) { data = { raw }; }
      return { response, data };
    }

    async function login(role, identifier) {
      const body = role === 'admin'
        ? { role, email: identifier, pin: '123456' }
        : { role, code: identifier, pin: '123456' };
      const initial = await request('/api/login', { method: 'POST', body });
      assert.equal(initial.response.status, 200, `Logowanie ${role} powinno się udać: ${JSON.stringify(initial.data)}`);

      if (role === 'admin') {
        assert.equal(initial.data.mfaSetupRequired, undefined, 'pierwsze logowanie administratora nie może wymagać konfiguracji TOTP');
        assert.equal(initial.data.mfaRequired, undefined, 'logowanie administratora nie może wymagać drugiego składnika');
        assert.equal(initial.data.user.role, 'admin');
      }

      const setCookie = initial.response.headers.get('set-cookie');
      assert.ok(setCookie, 'Serwer powinien wystawić cookie sesyjne bez dodatkowego etapu.');
      return setCookie.split(';', 1)[0];
    }

    async function queuePinResetForTest(userId, email) {
      const now = Math.floor(Date.now() / 1000);
      const expiresAt = now + 1800;
      const rawToken = crypto.randomBytes(32).toString('base64url');
      const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
      const key = crypto.createHash('sha256')
        .update('glos-uczniow:recovery-mail:v1:' + process.env.APP_SECRET)
        .digest();
      const iv = crypto.randomBytes(12);
      const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
      const encrypted = Buffer.concat([cipher.update(rawToken, 'utf8'), cipher.final()]);
      const info = await db.prepare(
        "INSERT INTO recovery_mail_queue(user_id,recipient_email,base_url,purpose,token_ciphertext,token_iv,token_tag,available_at,expires_at) VALUES(?,?,?,'pin_reset',?,?,?,?,?) RETURNING id"
      ).get(
        userId, email, base, encrypted.toString('base64url'), iv.toString('base64url'),
        cipher.getAuthTag().toString('base64url'), now, expiresAt
      );
      await db.prepare("INSERT INTO recovery_tokens(token_hash,user_id,purpose,expires_at) VALUES(?,?,'pin_reset',?)")
        .run(tokenHash, userId, expiresAt);
      return { jobId: Number(info.id), rawToken };
    }

    let adminCookie = await login('admin', 'ADMIN@EXAMPLE.TEST');
    const adminState = await request('/api/state', { cookie: adminCookie });
    assert.equal(adminState.response.status, 200, 'administrator should access the workspace immediately after e-mail and PIN');

    // Previous MFA endpoints are retired; administrator login is intentionally one step.
    const retiredMfaStatus = await request('/api/admin/mfa/status', { cookie: adminCookie });
    assert.equal(retiredMfaStatus.response.status, 404, 'admin MFA management endpoint must be retired');
    const retiredMfaLogin = await request('/api/login/mfa', { method: 'POST', body: {} });
    assert.equal(retiredMfaLogin.response.status, 404, 'admin second-factor login endpoint must be retired');

    // Administrator sessions remain short-lived even if a client submits the student-only rememberMe flag.
    const adminLogout = await request('/api/logout', { method: 'POST', cookie: adminCookie, body: {} });
    assert.equal(adminLogout.response.status, 200);
    const directAdminLogin = await request('/api/login', {
      method: 'POST',
      body: { role: 'admin', email: 'ADMIN@EXAMPLE.TEST', pin: '123456', rememberMe: true },
    });
    assert.equal(directAdminLogin.response.status, 200);
    assert.equal(directAdminLogin.data.mfaSetupRequired, undefined);
    assert.equal(directAdminLogin.data.mfaRequired, undefined);
    assert.equal(directAdminLogin.response.headers.get('set-cookie').includes('Max-Age='), false,
      'Sesja administratora nie może być utrwalona przez rememberMe.');
    adminCookie = directAdminLogin.response.headers.get('set-cookie').split(';', 1)[0];
    const legacyAdminLogin = await request('/api/login', {
      method: 'POST',
      body: { role: 'admin', code: 'ADM-TEST-001', pin: '123456' },
    });
    assert.equal(legacyAdminLogin.response.status, 400, 'administrator login code must not authenticate after the email-login change');
    const studentCookieA = await login('student', 'STU-TEST-001');
    const studentCookieB = await login('student', 'STU-TEST-002');

    // Council membership is additive: it does not change users.role and is assigned only by an administrator.
    const studentCookieD = await login('student', 'STU-TEST-004');
    const studentCannotGrantCouncil = await request('/api/admin/students/' + councilStudent + '/council-role', {
      method: 'PATCH', cookie: studentCookieD, body: { enabled: true },
    });
    assert.equal(studentCannotGrantCouncil.response.status, 403, 'Uczeń nie może samodzielnie przyznać sobie roli samorządu.');

    const councilGrant = await request('/api/admin/students/' + councilStudent + '/council-role', {
      method: 'PATCH', cookie: adminCookie, body: { enabled: true },
    });
    assert.equal(councilGrant.response.status, 200, 'Administrator powinien móc przyznać rolę aktywnemu uczniowi.');
    const revokedOldStudentSession = await request('/api/state', { cookie: studentCookieD });
    assert.equal(revokedOldStudentSession.response.status, 401, 'Nadanie roli musi unieważnić wcześniejsze sesje ucznia.');

    const councilLogin = await request('/api/login', {
      method: 'POST', body: { role: 'student', identifier: 'STU-TEST-004', pin: '123456', rememberMe: true },
    });
    assert.equal(councilLogin.response.status, 200);
    assert.equal(councilLogin.data.user.role, 'council', 'Zalogowany członek samorządu powinien otrzymać efektywną rolę council.');
    assert.equal(councilLogin.data.user.loginCode, null, 'Odpowiedź logowania samorządu nie może ujawniać kodu aktywacyjnego.');
    assert.equal(councilLogin.data.rememberMe, false, 'Samorząd nie może otrzymać wydłużonej sesji Remember me.');
    assert.ok(councilLogin.data.user.permissions.includes('events:manage'));
    const ordinaryStudentRememberLogin = await request('/api/login', {
      method: 'POST', body: { role: 'student', identifier: 'STU-TEST-001', pin: '123456', rememberMe: true },
    });
    assert.equal(ordinaryStudentRememberLogin.response.status, 200);
    assert.equal(ordinaryStudentRememberLogin.data.user.role, 'student');
    assert.equal(ordinaryStudentRememberLogin.data.rememberMe, true, 'Zwykły uczeń powinien zachować dobrowolną opcję dłuższej sesji.');
    assert.ok(ordinaryStudentRememberLogin.data.user.permissions.includes('student:participate'));
    const councilCookie = councilLogin.response.headers.get('set-cookie').split(';', 1)[0];

    const councilState = await request('/api/state', { cookie: councilCookie });
    assert.equal(councilState.response.status, 200);
    assert.equal(councilState.data.user.role, 'council');
    assert.equal(councilState.data.user.loginCode, null, 'Stan samorządu nie może ujawniać kodu logowania.');
    assert.deepEqual(councilState.data.students, [], 'Samorząd nie może otrzymywać listy kont uczniów.');
    assert.deepEqual(councilState.data.registrations, [], 'Samorząd nie może otrzymywać list zapisów z danymi uczestników.');
    assert.deepEqual(councilState.data.audit, [], 'Dziennik administracyjny musi pozostać niedostępny samorządowi.');
    assert.deepEqual(councilState.data.pointLog, [], 'Samorząd nie może otrzymywać globalnego dziennika punktów.');

    const unauthenticatedAdminAction = await request('/api/admin/events', {
      method: 'POST', body: { title: 'Bez sesji', date: '2026-12-10', time: '15:00', place: 'Aula' },
    });
    assert.equal(unauthenticatedAdminAction.response.status, 401, 'Niezalogowany użytkownik musi otrzymać 401.');
    const studentCannotCreateEvent = await request('/api/admin/events', {
      method: 'POST', cookie: studentCookieA,
      body: { title: 'Wydarzenie ucznia', date: '2026-12-10', time: '15:00', place: 'Aula' },
    });
    assert.equal(studentCannotCreateEvent.response.status, 403, 'Uczeń nie może tworzyć wydarzeń.');
    const studentCannotPublishSurvey = await request('/api/admin/surveys', {
      method: 'POST', cookie: studentCookieA,
      body: { title: 'Ankieta ucznia', questions: [{ id: 'q1', type: 'text', label: 'Pytanie', required: true }] },
    });
    assert.equal(studentCannotPublishSurvey.response.status, 403, 'Uczeń nie może publikować ankiet.');

    const councilEvent = await request('/api/admin/events', {
      method: 'POST', cookie: councilCookie,
      body: { title: 'Wydarzenie samorządu', date: '2026-12-10', time: '15:00', place: 'Aula', description: 'Testowe wydarzenie samorządu', capacity: 20 },
    });
    assert.equal(councilEvent.response.status, 201, 'Samorząd powinien móc utworzyć wydarzenie.');
    // Five synthetic registrations prove the council gets only a count, never a placeholder or identity list.
    for (const userId of [studentA, studentB, studentC, councilStudent, pendingStudent]) {
      await db.prepare('INSERT INTO event_registrations(event_id,user_id) VALUES(?,?)').run(councilEvent.data.id, userId);
    }
    const councilSurvey = await request('/api/admin/surveys', {
      method: 'POST', cookie: councilCookie,
      body: { title: 'Ankieta samorządu', description: 'Test', type: 'ZWYKŁA', points: 1, questions: [{ id: 'q1', type: 'single', label: 'Wybierz', required: true, options: ['A', 'B'] }] },
    });
    assert.equal(councilSurvey.response.status, 201, 'Samorząd powinien móc publikować ankiety.');
    const councilFeedback = await request('/api/admin/feedback', {
      method: 'POST', cookie: councilCookie,
      body: { title: 'Formularz samorządu', description: 'Test', category: 'Konsultacje', anonymous: true, questions: [{ id: 'q-feedback', type: 'text', label: 'Opinia', required: true }] },
    });
    assert.equal(councilFeedback.response.status, 201, 'Samorząd powinien móc tworzyć formularze opinii.');
    const councilImpact = await request('/api/admin/impact', {
      method: 'POST', cookie: councilCookie,
      body: { title: 'Rezultat samorządu', description: 'Opis testowy', status: 'W TRAKCIE' },
    });
    assert.equal(councilImpact.response.status, 201, 'Samorząd powinien móc publikować rezultaty.');
    const manageableIdeaId = (await db.prepare(
      'INSERT INTO ideas(title,description,category,user_id) VALUES(?,?,?,?)'
    ).run('Pomysł do zarządzania', 'Pomysł testowy ucznia', 'Kluby', studentA)).lastInsertRowid;
    const councilIdeaUpdate = await request('/api/admin/ideas/' + manageableIdeaId, {
      method: 'PATCH', cookie: councilCookie, body: { status: 'Analizujemy', reply: 'Samorząd analizuje ten pomysł.' },
    });
    assert.equal(councilIdeaUpdate.response.status, 200, 'Samorząd powinien móc zmieniać status i odpowiadać na pomysły.');

    const councilCannotCreateStudent = await request('/api/admin/students', {
      method: 'POST', cookie: councilCookie, body: { name: 'Nieuprawnione konto', className: '1A' },
    });
    assert.equal(councilCannotCreateStudent.response.status, 403, 'Samorząd nie może zakładać kont uczniów.');
    const councilCannotResetPin = await request('/api/admin/students/' + studentA + '/reset-pin', {
      method: 'POST', cookie: councilCookie, body: {},
    });
    assert.equal(councilCannotResetPin.response.status, 403, 'Samorząd nie może resetować PIN-ów.');
    const councilCannotChangeEmail = await request('/api/admin/students/' + studentA + '/email', {
      method: 'PATCH', cookie: councilCookie, body: { email: 'changed@example.test' },
    });
    assert.equal(councilCannotChangeEmail.response.status, 403, 'Samorząd nie może zmieniać e-maili odzyskiwania.');
    const councilCannotArchive = await request('/api/admin/archive/event/' + councilEvent.data.id, {
      method: 'PATCH', cookie: councilCookie, body: { archived: true },
    });
    assert.equal(councilCannotArchive.response.status, 403, 'Samorząd nie może wykonywać operacji archiwizacji.');
    const refreshedAdminStateForRoles = await request('/api/state', { cookie: adminCookie });
    const assignedStudent = refreshedAdminStateForRoles.data.students.find(item => Number(item.id) === Number(councilStudent));
    assert.equal(Number(assignedStudent?.councilMember), 1, 'Administrator powinien widzieć aktualną rolę członka samorządu.');


    // Concurrent wrong PIN attempts must increment the lockout counter atomically.
    const lockoutStudent = (await db.prepare(
      "INSERT INTO users(display_name,role,class_name,email,login_code,pin_hash,registration_completed_at) VALUES(?,'student',?,?,?,?,?)"
    ).run('Uczeń testu blokady', '1C', 'lockout@example.test', 'STU-LOCKOUT-001', pinHash, Math.floor(Date.now() / 1000))).lastInsertRowid;
    const simultaneousFailures = await Promise.all(Array.from({ length: 8 }, () => request('/api/login', {
      method: 'POST',
      body: { role: 'student', code: 'STU-LOCKOUT-001', pin: '000000' },
    })));
    assert.ok(simultaneousFailures.every((item) => item.response.status === 401));
    const lockoutState = await db.prepare('SELECT failed_attempts,locked_until FROM users WHERE id=?').get(lockoutStudent);
    assert.ok(Number(lockoutState.failed_attempts) >= 5 && Number(lockoutState.failed_attempts) <= 8, 'Równoczesne błędne logowania muszą doprowadzić do blokady bez utraty aktualizacji licznika.');
    assert.ok(Number(lockoutState.locked_until) > Math.floor(Date.now() / 1000), 'Po pięciu nieudanych próbach konto musi zostać zablokowane.');

    // Manual PIN recovery: public requests are generic and only the account email is used.
    const manualStudent = (await db.prepare(
      "INSERT INTO users(display_name,role,class_name,email,login_code,pin_hash,registration_completed_at) VALUES(?,'student',?,?,?,?,?)"
    ).run('Jan Kowalski', '2A', 'jan.kowalski@example.test', 'STU-MANUAL-001', pinHash, Math.floor(Date.now() / 1000))).lastInsertRowid;
    // Exercise the cross-feature case: council membership must not bypass or block
    // the mandatory temporary-PIN change flow before the effective council role applies.
    await db.prepare('INSERT INTO council_memberships(user_id,active) VALUES(?,1)').run(manualStudent);
    const manualRequest = await request('/api/recovery/manual-pin-request', {
      method: 'POST',
      body: { firstName: 'Jan', lastName: 'Kowalski', className: '2A', email: 'attacker@example.test' },
    });
    assert.equal(manualRequest.response.status, 200);
    assert.equal(manualRequest.data.message, 'Jeśli podane informacje pozwalają odnaleźć konto, zgłoszenie zostanie przekazane administratorowi do weryfikacji.');
    const manualRequestRow = await db.prepare("SELECT id,user_id,match_status,status,notification_status FROM pin_recovery_requests WHERE user_id=? ORDER BY id DESC LIMIT 1")
      .get(manualStudent);
    assert.ok(manualRequestRow, 'Zgłoszenie powinno zostać zapisane w bazie.');
    assert.equal(manualRequestRow.match_status, 'matched');
    assert.equal(manualRequestRow.status, 'pending');
    assert.equal(manualRequestRow.notification_status, 'queued', 'Powiadomienie administratora powinno trafić do kolejki SMTP.');
    const manualRequestId = Number(manualRequestRow.id);

    const manualRetry = await request('/api/recovery/manual-pin-request', {
      method: 'POST',
      body: { firstName: 'Jan', lastName: 'Kowalski', className: '2A' },
    });
    assert.equal(manualRetry.data.message, manualRequest.data.message, 'Odpowiedź przy powtórnym zgłoszeniu musi pozostać neutralna.');
    assert.equal(Number((await db.prepare('SELECT COUNT(*) AS n FROM pin_recovery_requests WHERE user_id=?').get(manualStudent)).n), 1,
      'Limit per konto powinien blokować ponowne zgłoszenie w okresie 15 minut.');

    const unmatchedRequest = await request('/api/recovery/manual-pin-request', {
      method: 'POST',
      body: { firstName: 'Nieistniejący', lastName: 'Uczeń', className: '2A' },
    });
    assert.equal(unmatchedRequest.data.message, manualRequest.data.message, 'Formularz nie może ujawniać, czy konto istnieje.');
    const unmatchedRow = await db.prepare("SELECT match_status,status FROM pin_recovery_requests WHERE match_status='unmatched' ORDER BY id DESC LIMIT 1").get();
    assert.equal(unmatchedRow.match_status, 'unmatched');
    assert.equal(unmatchedRow.status, 'unmatched');

    const studentAdminList = await request('/api/admin/pin-recovery', { cookie: studentCookieA });
    assert.equal(studentAdminList.response.status, 403, 'Uczeń nie może przeglądać zgłoszeń odzyskiwania PIN-u.');
    const pendingList = await request('/api/admin/pin-recovery', { cookie: adminCookie });
    assert.equal(pendingList.response.status, 200);
    assert.ok(pendingList.data.requests.some((item) => Number(item.id) === manualRequestId && item.email === 'jan.kowalski@example.test'),
      'Administrator powinien widzieć wyłącznie adres e-mail zapisany na koncie ucznia.');
    const forbiddenApproval = await request('/api/admin/pin-recovery/' + manualRequestId + '/approve', {
      method: 'POST', cookie: studentCookieA, body: {},
    });
    assert.equal(forbiddenApproval.response.status, 403, 'Uczeń nie może zatwierdzić własnego ani cudzego zgłoszenia.');

    const approval = await request('/api/admin/pin-recovery/' + manualRequestId + '/approve', {
      method: 'POST', cookie: adminCookie, body: {},
    });
    assert.equal(approval.response.status, 200, 'Administrator powinien móc zatwierdzić zgłoszenie.');
    const queuedPinMail = await db.prepare("SELECT recipient_email,pin_ciphertext,pin_iv,pin_tag,pin_hash,status FROM pin_recovery_mail_queue WHERE request_id=? AND mail_type='student_temporary_pin'")
      .get(manualRequestId);
    assert.equal(queuedPinMail.recipient_email, 'jan.kowalski@example.test', 'Adres odbiorcy musi pochodzić z konta ucznia, nie z formularza.');
    assert.ok(queuedPinMail.pin_ciphertext && queuedPinMail.pin_iv && queuedPinMail.pin_tag && queuedPinMail.pin_hash,
      'Przed dostarczeniem PIN może istnieć tylko zaszyfrowany sekret i jego hash.');
    assert.equal(queuedPinMail.status, 'queued');

    const recoveryMessages = [];
    await processPinRecoveryMailQueue(async (message) => {
      recoveryMessages.push(message);
      return { accepted: [message.to], rejected: [] };
    });
    const studentMessage = recoveryMessages.find((message) => message.to === 'jan.kowalski@example.test');
    const adminMessage = recoveryMessages.find((message) => message.to === 'admin@example.test');
    assert.ok(studentMessage, 'Tymczasowy PIN powinien trafić na zapisany adres ucznia.');
    assert.ok(adminMessage && /nowe zgłoszenie/i.test(adminMessage.text), 'Administrator powinien otrzymać krótkie powiadomienie bez PIN-u.');
    assert.equal(/\b\d{12}\b/.test(adminMessage.text), false, 'Powiadomienie administratora nie może zawierać tymczasowego PIN-u.');
    const tempPin = studentMessage.text.match(/Tymczasowy PIN:\s*(\d{12})/)?.[1];
    assert.match(tempPin || '', /^\d{12}$/, 'System powinien wygenerować 12-cyfrowy PIN.');
    assert.match(studentMessage.text, /72 godziny/, 'Wiadomość ucznia powinna informować o ważności 72 godzin.');
    assert.match(studentMessage.text, /potwierdzenia przyjęcia tej wiadomości przez serwer SMTP/, 'Wiadomość musi poprawnie wskazywać moment rozpoczęcia okresu 72 godzin.');
    assert.match(studentMessage.text, /ustawienie nowego|ustawienia nowego|ustawić nowy/i, 'Wiadomość powinna przypominać o zmianie PIN-u.');
    const sentCredential = await db.prepare('SELECT status,sent_at_ms,expires_at_ms FROM pin_recovery_credentials WHERE user_id=?').get(manualStudent);
    assert.equal(sentCredential.status, 'active');
    assert.equal(Number(sentCredential.expires_at_ms), Number(sentCredential.sent_at_ms) + 72 * 60 * 60 * 1000,
      'Ważność tymczasowego PIN-u musi wynosić dokładnie 72 godziny od przyjęcia wiadomości przez SMTP.');
    const clearedQueue = await db.prepare("SELECT pin_ciphertext,pin_iv,pin_tag,pin_hash,status FROM pin_recovery_mail_queue WHERE request_id=? AND mail_type='student_temporary_pin'")
      .get(manualRequestId);
    assert.equal(clearedQueue.status, 'sent');
    assert.equal(clearedQueue.pin_ciphertext, null);
    assert.equal(clearedQueue.pin_hash, null, 'Po przyjęciu wiadomości hash tymczasowego PIN-u przenosi się do rekordu konta.');

    const simultaneousTempLogins = await Promise.all([0, 1].map(() => request('/api/login', {
      method: 'POST', body: { role: 'student', identifier: 'STU-MANUAL-001', pin: tempPin },
    })));
    assert.deepEqual(simultaneousTempLogins.map((result) => result.response.status).sort(), [200, 401],
      'Równoczesne próby muszą atomowo dopuścić tylko jedno użycie tymczasowego PIN-u.');
    const tempLogin = simultaneousTempLogins.find((result) => result.response.status === 200);
    assert.equal(tempLogin.response.status, 200);
    assert.equal(tempLogin.data.mustChangePin, true, 'Logowanie tymczasowym PIN-em musi uruchomić obowiązkową zmianę.');
    assert.equal(tempLogin.data.user.role, 'student', 'Ograniczona sesja odzyskiwania musi zachować rolę student aż do ustawienia własnego PIN-u.');
    const temporaryCookie = tempLogin.response.headers.get('set-cookie').split(';', 1)[0];
    const claimedCredential = await db.prepare('SELECT status,login_used_at_ms FROM pin_recovery_credentials WHERE user_id=?').get(manualStudent);
    assert.equal(claimedCredential.status, 'active');
    assert.ok(Number(claimedCredential.login_used_at_ms) > 0, 'Pierwsze logowanie musi atomowo oznaczyć PIN jako wykorzystany.');
    const blockedWorkspace = await request('/api/state', { cookie: temporaryCookie });
    assert.equal(blockedWorkspace.response.status, 403, 'Ograniczona sesja nie może otwierać panelu aplikacji.');
    assert.equal(blockedWorkspace.data.code, 'PIN_CHANGE_REQUIRED');
    const temporaryStatus = await request('/api/recovery/temporary-pin/status', { cookie: temporaryCookie });
    assert.equal(temporaryStatus.data.required, true);
    const samePinAttempt = await request('/api/recovery/temporary-pin/change', {
      method: 'POST', cookie: temporaryCookie, body: { pin: tempPin, confirmPin: tempPin },
    });
    assert.equal(samePinAttempt.response.status, 400, 'Uczeń nie może ponownie ustawić tymczasowego PIN-u jako własnego PIN-u.');
    const changedPin = await request('/api/recovery/temporary-pin/change', {
      method: 'POST', cookie: temporaryCookie, body: { pin: '654321', confirmPin: '654321' },
    });
    assert.equal(changedPin.response.status, 200);
    assert.equal((await db.prepare('SELECT status FROM pin_recovery_credentials WHERE user_id=?').get(manualStudent)).status, 'used');
    const unlockedWorkspace = await request('/api/state', { cookie: temporaryCookie });
    assert.equal(unlockedWorkspace.response.status, 200, 'Po zmianie PIN-u sesja powinna uzyskać normalny dostęp.');
    assert.equal(unlockedWorkspace.data.user.role, 'council', 'Po zmianie PIN-u aktywne członkostwo powinno przywrócić efektywną rolę samorządu.');
    const oldTemporaryPinLogin = await request('/api/login', {
      method: 'POST', body: { role: 'student', identifier: 'STU-MANUAL-001', pin: tempPin },
    });
    assert.equal(oldTemporaryPinLogin.response.status, 401, 'Tymczasowy PIN musi przestać działać natychmiast po zmianie.');
    const personalPinLogin = await request('/api/login', {
      method: 'POST', body: { role: 'student', identifier: 'STU-MANUAL-001', pin: '654321' },
    });
    assert.equal(personalPinLogin.response.status, 200);
    assert.equal(personalPinLogin.data.mustChangePin, false);
    assert.equal(personalPinLogin.data.user.role, 'council', 'Następne logowanie osobistym PIN-em powinno zachować rolę samorządu.');

    // A later recovery for the same student must not make an older request cancel the current PIN.
    await db.prepare('UPDATE pin_recovery_requests SET created_at_ms=? WHERE id=?')
      .run(Date.now() - 16 * 60 * 1000, manualRequestId);
    const reissuedRequest = await request('/api/recovery/manual-pin-request', {
      method: 'POST', body: { firstName: 'Jan', lastName: 'Kowalski', className: '2A' },
    });
    assert.equal(reissuedRequest.response.status, 200);
    const latestRequest = await db.prepare('SELECT id FROM pin_recovery_requests WHERE user_id=? ORDER BY id DESC LIMIT 1').get(manualStudent);
    const latestRequestId = Number(latestRequest.id);
    assert.notEqual(latestRequestId, manualRequestId);
    const reissueApproval = await request('/api/admin/pin-recovery/' + latestRequestId + '/approve', {
      method: 'POST', cookie: adminCookie, body: {},
    });
    assert.equal(reissueApproval.response.status, 200);
    const reissueMessages = [];
    await processPinRecoveryMailQueue(async (message) => { reissueMessages.push(message); return { accepted: [message.to], rejected: [] }; });
    const currentCredential = await db.prepare('SELECT status,request_id FROM pin_recovery_credentials WHERE user_id=?').get(manualStudent);
    assert.equal(currentCredential.status, 'active');
    assert.equal(Number(currentCredential.request_id), latestRequestId);
    const staleCancel = await request('/api/admin/pin-recovery/' + manualRequestId + '/cancel', {
      method: 'POST', cookie: adminCookie, body: {},
    });
    assert.equal(staleCancel.response.status, 404, 'Starsze zgłoszenie nie może unieważnić PIN-u przyznanego w nowszym zgłoszeniu.');
    const currentAfterStaleCancel = await db.prepare('SELECT status,request_id FROM pin_recovery_credentials WHERE user_id=?').get(manualStudent);
    assert.equal(currentAfterStaleCancel.status, 'active');
    assert.equal(Number(currentAfterStaleCancel.request_id), latestRequestId);

    // An expired temporary PIN must be denied at the exact persisted deadline.
    const expiredStudent = (await db.prepare(
      "INSERT INTO users(display_name,role,class_name,email,login_code,pin_hash,registration_completed_at) VALUES(?,'student',?,?,?,?,?)"
    ).run('Anna Wygasła', '2B', 'anna.expired@example.test', 'STU-EXPIRED-001', pinHash, Math.floor(Date.now() / 1000))).lastInsertRowid;
    const expiredRequest = await request('/api/recovery/manual-pin-request', {
      method: 'POST', body: { firstName: 'Anna', lastName: 'Wygasła', className: '2B' },
    });
    const expiredRequestId = Number((await db.prepare('SELECT id FROM pin_recovery_requests WHERE user_id=? ORDER BY id DESC LIMIT 1').get(expiredStudent)).id);
    assert.equal(expiredRequest.response.status, 200);
    const expiredApprove = await request('/api/admin/pin-recovery/' + expiredRequestId + '/approve', { method: 'POST', cookie: adminCookie, body: {} });
    assert.equal(expiredApprove.response.status, 200);
    const expiredMessages = [];
    await processPinRecoveryMailQueue(async (message) => { expiredMessages.push(message); return { accepted: [message.to], rejected: [] }; });
    const expiredPin = expiredMessages.find((message) => message.to === 'anna.expired@example.test').text.match(/Tymczasowy PIN:\s*(\d{12})/)?.[1];
    await db.prepare("UPDATE pin_recovery_credentials SET expires_at_ms=? WHERE user_id=?").run(Date.now() - 1, expiredStudent);
    const expiredLogin = await request('/api/login', {
      method: 'POST', body: { role: 'student', identifier: 'STU-EXPIRED-001', pin: expiredPin },
    });
    assert.equal(expiredLogin.response.status, 401, 'PIN musi przestać działać po upływie zapisanego terminu.');
    assert.equal((await db.prepare('SELECT status FROM pin_recovery_credentials WHERE user_id=?').get(expiredStudent)).status, 'expired');

    // An administrator can immediately revoke an active temporary PIN and its sessions.
    const cancelledStudent = (await db.prepare(
      "INSERT INTO users(display_name,role,class_name,email,login_code,pin_hash,registration_completed_at) VALUES(?,'student',?,?,?,?,?)"
    ).run('Piotr Anulowany', '2B', 'piotr.cancelled@example.test', 'STU-CANCEL-001', pinHash, Math.floor(Date.now() / 1000))).lastInsertRowid;
    await request('/api/recovery/manual-pin-request', { method: 'POST', body: { firstName: 'Piotr', lastName: 'Anulowany', className: '2B' } });
    const cancelledRequestId = Number((await db.prepare('SELECT id FROM pin_recovery_requests WHERE user_id=? ORDER BY id DESC LIMIT 1').get(cancelledStudent)).id);
    const cancelledApprove = await request('/api/admin/pin-recovery/' + cancelledRequestId + '/approve', { method: 'POST', cookie: adminCookie, body: {} });
    assert.equal(cancelledApprove.response.status, 200);
    const cancelledMessages = [];
    await processPinRecoveryMailQueue(async (message) => { cancelledMessages.push(message); return { accepted: [message.to], rejected: [] }; });
    const cancelledPin = cancelledMessages.find((message) => message.to === 'piotr.cancelled@example.test').text.match(/Tymczasowy PIN:\s*(\d{12})/)?.[1];
    const cancelPin = await request('/api/admin/pin-recovery/' + cancelledRequestId + '/cancel', { method: 'POST', cookie: adminCookie, body: {} });
    assert.equal(cancelPin.response.status, 200);
    const cancelledLogin = await request('/api/login', {
      method: 'POST', body: { role: 'student', identifier: 'STU-CANCEL-001', pin: cancelledPin },
    });
    assert.equal(cancelledLogin.response.status, 401, 'Unieważniony PIN nie może umożliwiać logowania.');

    const resetWinner = { pin: '123456' };
    // Student-code reminders must resolve exactly one matching account.
    const uniqueCodeRecovery = await request('/api/recovery/forgot-student-code', {
      method: 'POST',
      body: { firstName: 'Uczeń Testowy', lastName: 'A', className: '1A', email: 'student-a@example.test' },
    });
    assert.equal(uniqueCodeRecovery.response.status, 200);
    const uniqueCodeRecoveryEvents = Number((await db.prepare(
      "SELECT COUNT(*) AS n FROM recovery_mail_events WHERE user_id=? AND purpose='student_code'"
    ).get(studentA)).n);
    assert.equal(uniqueCodeRecoveryEvents, 1, 'Jednoznaczne dane ucznia powinny uruchomić przypomnienie kodu.');

    const duplicateCodeStudentA = (await db.prepare(
      "INSERT INTO users(display_name,role,class_name,email,login_code,pin_hash,registration_completed_at) VALUES(?,'student',?,?,?,?,?)"
    ).run('Uczeń Duplikat', '2B', 'shared-code@example.test', 'STU-DUP-CODE-001', pinHash, Math.floor(Date.now() / 1000))).lastInsertRowid;
    const duplicateCodeStudentB = (await db.prepare(
      "INSERT INTO users(display_name,role,class_name,email,login_code,pin_hash,registration_completed_at) VALUES(?,'student',?,?,?,?,?)"
    ).run('Uczeń Duplikat', '2B', 'shared-code@example.test', 'STU-DUP-CODE-002', pinHash, Math.floor(Date.now() / 1000))).lastInsertRowid;
    const ambiguousCodeRecovery = await request('/api/recovery/forgot-student-code', {
      method: 'POST',
      body: { firstName: 'Uczeń', lastName: 'Duplikat', className: '2B', email: 'shared-code@example.test' },
    });
    assert.equal(ambiguousCodeRecovery.response.status, 200, 'Odpowiedź odzyskiwania kodu nie powinna ujawniać, czy konto istnieje.');
    const ambiguousCodeRecoveryEvents = Number((await db.prepare(
      "SELECT COUNT(*) AS n FROM recovery_mail_events WHERE user_id IN (?,?) AND purpose='student_code'"
    ).get(duplicateCodeStudentA, duplicateCodeStudentB)).n);
    assert.equal(ambiguousCodeRecoveryEvents, 0, 'Niejednoznaczne dopasowanie nie może wysłać kodu żadnemu z kont.');
    // A queued email must be dropped if its bearer token was revoked before the worker sends it.
    const invalidatedQueueStudent = (await db.prepare(
      "INSERT INTO users(display_name,role,class_name,email,login_code,pin_hash,registration_completed_at) VALUES(?,'student',?,?,?,?,?)"
    ).run('Uczeń testu unieważnienia kolejki', '1B', 'invalidated-queue@example.test', 'STU-QUEUE-INVALID-001', pinHash, Math.floor(Date.now() / 1000))).lastInsertRowid;
    const invalidatedQueue = await queuePinResetForTest(invalidatedQueueStudent, 'invalidated-queue@example.test');
    await db.prepare("DELETE FROM recovery_tokens WHERE user_id=? AND purpose='pin_reset'").run(invalidatedQueueStudent);
    let invalidatedDeliveryCount = 0;
    await processRecoveryMailQueue(async () => { invalidatedDeliveryCount += 1; });
    const invalidatedQueueRow = await db.prepare(
      'SELECT status,token_ciphertext,token_iv,token_tag FROM recovery_mail_queue WHERE id=?'
    ).get(invalidatedQueue.jobId);
    assert.equal(invalidatedDeliveryCount, 0, 'Worker nie może wysłać e-maila, gdy token odzyskiwania został wcześniej unieważniony.');
    assert.equal(invalidatedQueueRow.status, 'failed');
    assert.equal(invalidatedQueueRow.token_ciphertext, null);
    assert.equal(invalidatedQueueRow.token_iv, null);
    assert.equal(invalidatedQueueRow.token_tag, null);

    // Legacy administrator-reset queue: SMTP configuration failures must not consume the six delivery attempts.
    const authRetryJob = await queuePinResetForTest(adminId, 'admin@example.test');
    const capturedQueueErrors = [];
    const originalConsoleError = console.error;
    console.error = (...args) => { capturedQueueErrors.push(args.join(' ')); };
    try {
      for (let attempt = 0; attempt < 8; attempt += 1) {
        await db.prepare('UPDATE recovery_mail_queue SET available_at=? WHERE id=?').run(Math.floor(Date.now() / 1000) - 1, authRetryJob.jobId);
        await processRecoveryMailQueue(async () => {
          throw Object.assign(new Error('Invalid login: 535-5.7.8 Username and Password not accepted.'), { code: 'EAUTH', responseCode: 535 });
        });
      }
      for (let attempt = 0; attempt < 8; attempt += 1) {
        await db.prepare('UPDATE recovery_mail_queue SET available_at=? WHERE id=?').run(Math.floor(Date.now() / 1000) - 1, authRetryJob.jobId);
        await processRecoveryMailQueue(async () => {
          throw Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' });
        });
      }
    } finally {
      console.error = originalConsoleError;
    }
    const authRetryRow = await db.prepare('SELECT status,attempts,last_error,token_ciphertext FROM recovery_mail_queue WHERE id=?').get(authRetryJob.jobId);
    assert.equal(authRetryRow.status, 'queued', 'Błędy EAUTH/535 i połączenia nie mogą trwale zakończyć starszego zadania SMTP.');
    assert.ok(Number(authRetryRow.attempts) >= 16, 'Test powinien przekroczyć sześć prób dla błędów konfiguracyjnych.');
    assert.equal(authRetryRow.last_error, 'SMTP_CONNECTION_FAILED');
    assert.ok(authRetryRow.token_ciphertext, 'Zaszyfrowany token musi pozostać możliwy do ponowienia przed wygaśnięciem.');
    assert.ok(!capturedQueueErrors.some((line) => line.includes(authRetryJob.rawToken)), 'Surowy token resetujący nie może trafiać do logów.');
    await db.prepare('UPDATE recovery_mail_queue SET available_at=? WHERE id=?').run(Math.floor(Date.now() / 1000) - 1, authRetryJob.jobId);
    await processRecoveryMailQueue(async (message) => ({ accepted: [message.to], rejected: [] }));
    const deliveredAuthRetryRow = await db.prepare('SELECT status,token_ciphertext FROM recovery_mail_queue WHERE id=?').get(authRetryJob.jobId);
    assert.equal(deliveredAuthRetryRow.status, 'sent', 'Starsza kolejka powinna wysłać wiadomość po naprawieniu konfiguracji SMTP.');
    assert.equal(deliveredAuthRetryRow.token_ciphertext, null, 'Po wysyłce szyfrogram tokenu musi zostać wyczyszczony.');

    // Permanent recipient rejection continues to use the normal six-attempt limit.
    const recipientRetryJob = await queuePinResetForTest(adminId, 'admin@example.test');
    for (let attempt = 0; attempt < 6; attempt += 1) {
      await db.prepare('UPDATE recovery_mail_queue SET available_at=? WHERE id=?').run(Math.floor(Date.now() / 1000) - 1, recipientRetryJob.jobId);
      await processRecoveryMailQueue(async () => {
        throw Object.assign(new Error('All recipients were rejected'), { code: 'EENVELOPE', responseCode: 550 });
      });
    }
    const recipientRetryRow = await db.prepare('SELECT status,attempts,last_error,token_ciphertext FROM recovery_mail_queue WHERE id=?').get(recipientRetryJob.jobId);
    assert.equal(recipientRetryRow.status, 'failed');
    assert.equal(Number(recipientRetryRow.attempts), 6);
    assert.equal(recipientRetryRow.last_error, 'SMTP_RECIPIENT_REJECTED');
    assert.equal(recipientRetryRow.token_ciphertext, null);

    // Nodemailer may resolve when a recipient is listed as rejected; do not mark that job sent.
    const rejectedInfoJob = await queuePinResetForTest(adminId, 'admin@example.test');
    await db.prepare('UPDATE recovery_mail_queue SET available_at=? WHERE id=?').run(Math.floor(Date.now() / 1000) - 1, rejectedInfoJob.jobId);
    await processRecoveryMailQueue(async (message) => ({ accepted: [], rejected: [message.to] }));
    const rejectedInfoRow = await db.prepare('SELECT status,attempts,last_error,token_ciphertext FROM recovery_mail_queue WHERE id=?').get(rejectedInfoJob.jobId);
    assert.equal(rejectedInfoRow.status, 'queued', 'Odrzucony odbiorca w odpowiedzi Nodemailera nie może zostać oznaczony jako wysłany.');
    assert.equal(Number(rejectedInfoRow.attempts), 1);
    assert.equal(rejectedInfoRow.last_error, 'SMTP_RECIPIENT_NOT_ACCEPTED');
    assert.ok(rejectedInfoRow.token_ciphertext, 'Token musi pozostać zaszyfrowany do kolejnej próby.');

    // Expired legacy queue jobs are terminal and their encrypted bearer material is cleared.
    const expiredLegacyJob = await queuePinResetForTest(adminId, 'admin@example.test');
    await db.prepare('UPDATE recovery_mail_queue SET expires_at=? WHERE id=?').run(Math.floor(Date.now() / 1000) - 1, expiredLegacyJob.jobId);
    await processRecoveryMailQueue(async () => { throw new Error('Expired job must not be sent'); });
    const expiredLegacyRow = await db.prepare('SELECT status,last_error,token_ciphertext,token_iv,token_tag FROM recovery_mail_queue WHERE id=?').get(expiredLegacyJob.jobId);
    assert.equal(expiredLegacyRow.status, 'failed');
    assert.equal(expiredLegacyRow.last_error, 'mail_queue_expired');
    assert.equal(expiredLegacyRow.token_ciphertext, null);
    assert.equal(expiredLegacyRow.token_iv, null);
    assert.equal(expiredLegacyRow.token_tag, null);


    // The same activated student account must accept either the school-issued code or its linked email.
    const studentEmailLogin = await request('/api/login', {
      method: 'POST',
      body: { role: 'student', identifier: '  STUDENT-A@EXAMPLE.TEST  ', pin: '123456' },
    });
    assert.equal(studentEmailLogin.response.status, 200, 'Uczeń powinien móc zalogować się przypisanym adresem e-mail.');
    assert.ok(studentEmailLogin.response.headers.get('set-cookie'), 'Logowanie e-mailem powinno utworzyć zwykłą sesję.');
    const studentAdminEmailLogin = await request('/api/login', {
      method: 'POST',
      body: { role: 'student', identifier: 'admin@example.test', pin: '123456' },
    });
    assert.equal(studentAdminEmailLogin.response.status, 401, 'Adres administratora nie może uwierzytelniać konta ucznia.');

    // Shared recovery emails are ambiguous for sign-in; fail closed and retain unique-code access.
    const duplicateEmailStudent = await db.prepare(
      "INSERT INTO users(display_name,role,class_name,email,login_code,pin_hash,registration_completed_at) VALUES(?,'student',?,?,?,?,?)"
    ).run('Uczeń ze wspólnym e-mailem', '1A', 'student-a@example.test', 'STU-TEST-DUP', pinHash, Math.floor(Date.now() / 1000));
    const ambiguousEmailLogin = await request('/api/login', {
      method: 'POST',
      body: { role: 'student', identifier: 'student-a@example.test', pin: '123456' },
    });
    assert.equal(ambiguousEmailLogin.response.status, 401, 'Wspólny e-mail nie może przypadkowo wybrać jednego z kilku kont.');

    const recoveryEventsBeforeAmbiguous = Number((await db.prepare(
      "SELECT COUNT(*) AS n FROM recovery_mail_events WHERE user_id IN (?,?) AND purpose='pin_reset'"
    ).get(studentA, Number(duplicateEmailStudent.lastInsertRowid))).n);
    const ambiguousPinRecovery = await request('/api/recovery/forgot-pin', {
      method: 'POST',
      body: { role: 'student', email: 'student-a@example.test' },
    });
    assert.equal(ambiguousPinRecovery.response.status, 200, 'Odpowiedź odzyskiwania nie może ujawniać, czy e-mail jest przypisany do wielu kont.');
    const recoveryEventsAfterAmbiguous = Number((await db.prepare(
      "SELECT COUNT(*) AS n FROM recovery_mail_events WHERE user_id IN (?,?) AND purpose='pin_reset'"
    ).get(studentA, Number(duplicateEmailStudent.lastInsertRowid))).n);
    assert.equal(recoveryEventsAfterAmbiguous, recoveryEventsBeforeAmbiguous, 'Wspólny e-mail nie może uruchomić resetu PIN-u żadnego z kont.');

    const duplicateAccountCodeLogin = await request('/api/login', {
      method: 'POST',
      body: { role: 'student', identifier: 'STU-TEST-DUP', pin: '123456' },
    });
    assert.equal(duplicateAccountCodeLogin.response.status, 200, 'Przy współdzielonym e-mailu indywidualny kod nadal musi działać.');
    await db.prepare('DELETE FROM users WHERE id=?').run(duplicateEmailStudent.lastInsertRowid);

    const forbidden = await request('/api/admin/surveys', {
      method: 'POST',
      cookie: studentCookieA,
      body: { title: 'Nieuprawniona ankieta' },
    });
    assert.equal(forbidden.response.status, 403, 'Uczeń nie może tworzyć ankiet administratora.');

    const crossOriginRequest = await request('/api/admin/surveys', {
      method: 'POST',
      cookie: adminCookie,
      origin: 'https://attacker.example',
      body: { title: 'Żądanie z obcej witryny', questions: [{ id: 'q1', type: 'text', label: 'Pytanie', required: true }] },
    });
    assert.equal(crossOriginRequest.response.status, 403, 'Żądania mutujące z obcej witryny muszą być odrzucane.');

    const survey = await request('/api/admin/surveys', {
      method: 'POST',
      cookie: adminCookie,
      body: {
        title: 'Test PostgreSQL',
        description: 'Ankieta integracyjna',
        type: 'ANONIMOWA',
        points: 1,
        questions: [{ id: 'q1', type: 'single', label: 'Wybierz odpowiedź', required: true, options: ['A', 'B'] }],
      },
    });
    assert.equal(survey.response.status, 201, `Administrator powinien utworzyć ankietę: ${JSON.stringify(survey.data)}`);
    const voteBody = { surveyId: survey.data.id, answers: [{ questionId: 'q1', answer: 'A' }] };
    const vote = await request('/api/student/vote', { method: 'POST', cookie: studentCookieA, body: voteBody });
    assert.equal(vote.response.status, 200, `Pierwszy głos powinien zostać zapisany: ${JSON.stringify(vote.data)}`);
    assert.equal(vote.data.pointsAwarded, 0, 'Anonimowa ankieta nie może przyznawać punktów indywidualnie.');
    const anonymousVoteRow = await db.prepare('SELECT user_id,created_at FROM survey_votes WHERE survey_id=?').get(survey.data.id);
    assert.equal(anonymousVoteRow.user_id, null, 'Anonimowa odpowiedź nie może przechowywać identyfikatora ucznia.');
    const anonymousVoteMark = await db.prepare('SELECT created_at FROM survey_vote_marks WHERE survey_id=? AND user_id=?').get(survey.data.id, studentA);
    assert.equal(Number(anonymousVoteMark.created_at), 0, 'Znacznik jednokrotnego głosowania w trybie anonimowym nie może zawierać dokładnego czasu.');
    assert.equal(Number((await db.prepare("SELECT COUNT(*) AS n FROM points_log WHERE user_id=? AND action='Udział w ankiecie'").get(studentA)).n), 0, 'Anonimowa ankieta nie może tworzyć indywidualnego wpisu punktowego.');
    assert.equal(Number((await db.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action='voted' AND entity_type='survey' AND entity_id=? AND user_id=?").get(survey.data.id, studentA)).n), 0, 'Anonimowa ankieta nie może tworzyć indywidualnego wpisu dziennika.');
    const duplicateVote = await request('/api/student/vote', { method: 'POST', cookie: studentCookieA, body: voteBody });
    assert.equal(duplicateVote.response.status, 409, 'Drugie głosowanie tego samego ucznia musi zostać zablokowane.');

    const ordinarySurvey = await request('/api/admin/surveys', {
      method: 'POST', cookie: adminCookie,
      body: { title: 'Test ankiety zwykłej', description: 'Ankieta z identyfikacją udziału', type: 'ZWYKŁA', points: 1, questions: [{ id: 'q1', type: 'single', label: 'Wybierz odpowiedź', required: true, options: ['A', 'B'] }] },
    });
    assert.equal(ordinarySurvey.response.status, 201);
    const ordinaryVote = await request('/api/student/vote', { method: 'POST', cookie: studentCookieB, body: { surveyId: ordinarySurvey.data.id, answers: [{ questionId: 'q1', answer: 'B' }] } });
    assert.equal(ordinaryVote.response.status, 200);
    assert.equal(ordinaryVote.data.pointsAwarded, 1, 'Ankieta zwykła powinna zachować naliczanie punktów.');
    const ordinaryVoteRow = await db.prepare('SELECT user_id FROM survey_votes WHERE survey_id=?').get(ordinarySurvey.data.id);
    assert.equal(String(ordinaryVoteRow.user_id), String(studentB), 'Ankieta zwykła może zachować identyfikację głosującego.');
    const ordinaryVoteMark = await db.prepare('SELECT created_at FROM survey_vote_marks WHERE survey_id=? AND user_id=?').get(ordinarySurvey.data.id, studentB);
    assert.ok(Number(ordinaryVoteMark.created_at) > 0, 'Ankieta zwykła zachowuje znacznik czasu udziału.');

    const invalidCalendarDate = await request('/api/admin/events', {
      method: 'POST',
      cookie: adminCookie,
      body: { title: 'Nieprawidłowa data', date: '2026-02-30', time: '15:00', place: 'Aula' },
    });
    assert.equal(invalidCalendarDate.response.status, 400, 'Nieistniejąca data kalendarzowa musi zostać odrzucona.');

    const invalidClockTime = await request('/api/admin/events', {
      method: 'POST',
      cookie: adminCookie,
      body: { title: 'Nieprawidłowa godzina', date: '2026-11-20', time: '24:00', place: 'Aula' },
    });
    assert.equal(invalidClockTime.response.status, 400, 'Godzina spoza zakresu 00:00–23:59 musi zostać odrzucona.');

    const event = await request('/api/admin/events', {
      method: 'POST',
      cookie: adminCookie,
      body: { title: 'Test limitu miejsc', date: '2026-11-20', time: '15:00', place: 'Aula', description: 'Test', capacity: 1 },
    });
    assert.equal(event.response.status, 201, `Administrator powinien utworzyć wydarzenie: ${JSON.stringify(event.data)}`);

    const registrations = await Promise.all([
      request('/api/student/register', { method: 'POST', cookie: studentCookieA, body: { eventId: event.data.id } }),
      request('/api/student/register', { method: 'POST', cookie: studentCookieB, body: { eventId: event.data.id } }),
    ]);
    const registrationStatuses = registrations.map((item) => item.response.status).sort();
    assert.deepEqual(registrationStatuses, [200, 409], 'Przy jednym miejscu dokładnie jeden równoczesny zapis może się udać.');

    const openFeedback = await request(`/api/admin/events/${event.data.id}/feedback/open`, {
      method: 'POST', cookie: adminCookie, body: {},
    });
    assert.equal(openFeedback.response.status, 200);
    const registeredIndex = registrations.findIndex((item) => item.response.status === 200);
    assert.notEqual(registeredIndex, -1, 'Musi istnieć jeden zwycięski zapis na wydarzenie.');
    const registeredCookie = registeredIndex === 0 ? studentCookieA : studentCookieB;
    const unregisteredCookie = registeredIndex === 0 ? studentCookieB : studentCookieA;
    const unregisteredStudentId = registeredIndex === 0 ? studentB : studentA;
    const pointsBeforeRejectedFeedback = Number((await db.prepare(
      'SELECT COALESCE(SUM(points),0) AS n FROM points_log WHERE user_id=?'
    ).get(unregisteredStudentId)).n || 0);
    const rejectedEventFeedback = await request('/api/student/event-feedback', {
      method: 'POST',
      cookie: unregisteredCookie,
      body: { eventId: event.data.id, rating: 5, note: 'Nie powinno zostać zapisane.' },
    });
    assert.equal(rejectedEventFeedback.response.status, 403, 'Uczeń niezapisany na wydarzenie nie może wysłać opinii.');
    const pointsAfterRejectedFeedback = Number((await db.prepare(
      'SELECT COALESCE(SUM(points),0) AS n FROM points_log WHERE user_id=?'
    ).get(unregisteredStudentId)).n || 0);
    assert.equal(pointsAfterRejectedFeedback, pointsBeforeRejectedFeedback, 'Odrzucona opinia nie może przyznawać punktów.');

    const eventFeedback = await request('/api/student/event-feedback', {
      method: 'POST',
      cookie: registeredCookie,
      body: { eventId: event.data.id, rating: 5, note: 'PRIVACY-CHECK-DO-NOT-EXPOSE' },
    });
    assert.equal(eventFeedback.response.status, 200, 'Uczeń zapisany na wydarzenie powinien móc wysłać opinię.');

    const privateIdeaA = await db.prepare(
      "INSERT INTO ideas(title,description,category,user_id) VALUES(?,?,?,?)"
    ).run('Pomysł A', 'Test prywatności', 'Test', studentA);
    const privateIdeaB = await db.prepare(
      "INSERT INTO ideas(title,description,category,user_id) VALUES(?,?,?,?)"
    ).run('Pomysł B', 'Test prywatności', 'Test', studentB);

    const submittedIdea = await request('/api/student/ideas', {
      method: 'POST',
      cookie: studentCookieA,
      body: { title: 'Pomysł przesłany przez ucznia', description: 'Prosimy o uruchomienie szkolnego klubu planszówek.', category: 'Kluby' },
    });
    assert.equal(submittedIdea.response.status, 201, 'Uczeń powinien móc przesłać pomysł przez API.');
    assert.equal(submittedIdea.data.pointsAwarded, 2, 'Za przesłanie pomysłu należy przyznać punkty dokładnie zgodnie z odpowiedzią API.');
    const submittedIdeaRow = await db.prepare('SELECT id FROM ideas WHERE user_id=? AND title=? ORDER BY id DESC LIMIT 1')
      .get(studentA, 'Pomysł przesłany przez ucznia');
    assert.ok(submittedIdeaRow, 'Pomysł przesłany przez ucznia powinien zostać zapisany w PostgreSQL.');

    const unauthorizedFeedbackForm = await request('/api/admin/feedback', {
      method: 'POST',
      cookie: studentCookieA,
      body: { title: 'Nieuprawniony formularz', questions: [{ id: 'q1', type: 'text', label: 'Pytanie', required: true }] },
    });
    assert.equal(unauthorizedFeedbackForm.response.status, 403, 'Uczeń nie może publikować formularzy administratora.');

    const feedbackForm = await request('/api/admin/feedback', {
      method: 'POST',
      cookie: adminCookie,
      body: {
        title: 'Test formularza opinii',
        description: 'Testowy formularz w środowisku CI.',
        relatedEvent: 'Test wydarzenia',
        category: 'Organizacja',
        short: false,
        points: 2,
        anonymous: true,
        questions: [{ id: 'q-feedback', type: 'text', label: 'Co warto poprawić?', required: true }],
      },
    });
    assert.equal(feedbackForm.response.status, 201, `Administrator powinien opublikować formularz opinii: ${JSON.stringify(feedbackForm.data)}`);

    const feedbackSubmission = await request(`/api/student/feedback/${feedbackForm.data.id}/submit`, {
      method: 'POST',
      cookie: studentCookieA,
      body: { answers: [{ questionId: 'q-feedback', answer: 'Więcej spotkań klubów po lekcjach.' }] },
    });
    assert.equal(feedbackSubmission.response.status, 200, 'Uczeń powinien móc wysłać odpowiedź w aktywnym formularzu.');
    assert.equal(feedbackSubmission.data.pointsAwarded, 0, 'Anonimowy formularz nie może przyznawać punktów indywidualnie.');
    const anonymousFeedbackMark = await db.prepare('SELECT created_at FROM feedback_submission_marks WHERE form_id=? AND user_id=?').get(feedbackForm.data.id, studentA);
    assert.equal(Number(anonymousFeedbackMark.created_at), 0, 'Znacznik anonimowego formularza nie może zawierać dokładnego czasu.');
    assert.equal(Number((await db.prepare("SELECT COUNT(*) AS n FROM points_log WHERE user_id=? AND action='Przekazanie odpowiedzi zwrotnej'").get(studentA)).n), 0, 'Anonimowy formularz nie może tworzyć indywidualnego wpisu punktowego.');
    assert.equal(Number((await db.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action='submitted' AND entity_type='feedback' AND entity_id=? AND user_id=?").get(feedbackForm.data.id, studentA)).n), 0, 'Anonimowy formularz nie może tworzyć indywidualnego wpisu dziennika.');

    const ordinaryFeedbackForm = await request('/api/admin/feedback', {
      method: 'POST', cookie: adminCookie,
      body: { title: 'Test formularza zwykłego', description: 'Formularz z identyfikacją', category: 'Test', points: 2, anonymous: false, questions: [{ id: 'q-ordinary', type: 'text', label: 'Co poprawić?', required: true }] },
    });
    assert.equal(ordinaryFeedbackForm.response.status, 201);
    const ordinaryFeedbackSubmission = await request(`/api/student/feedback/${ordinaryFeedbackForm.data.id}/submit`, {
      method: 'POST', cookie: studentCookieB,
      body: { answers: [{ questionId: 'q-ordinary', answer: 'Więcej miejsc do nauki.' }] },
    });
    assert.equal(ordinaryFeedbackSubmission.response.status, 200);
    assert.equal(ordinaryFeedbackSubmission.data.pointsAwarded, 2, 'Nieanonimowy formularz powinien zachować naliczanie punktów.');
    const ordinaryFeedbackResponse = await db.prepare('SELECT user_id FROM feedback_responses WHERE form_id=?').get(ordinaryFeedbackForm.data.id);
    assert.equal(String(ordinaryFeedbackResponse.user_id), String(studentB), 'Nieanonimowy formularz zachowuje identyfikację respondenta.');
    const ordinaryFeedbackMark = await db.prepare('SELECT created_at FROM feedback_submission_marks WHERE form_id=? AND user_id=?').get(ordinaryFeedbackForm.data.id, studentB);
    assert.ok(Number(ordinaryFeedbackMark.created_at) > 0, 'Nieanonimowy formularz zachowuje znacznik czasu.');

    // A survey with any free-text question must not expose aggregates to council,
    // even when a choice question appears first and the response cohort reaches five.
    const mixedFreeTextSurvey = await db.prepare(
      "INSERT INTO surveys(title,description,anonymous,points,status,questions_json,created_by) VALUES(?,?,1,0,'active',?,?)"
    ).run(
      'Ankieta mieszana — test prywatności',
      'Fikcyjna ankieta z pytaniem wyboru i tekstowym.',
      JSON.stringify([
        { id: 'q-choice-first', type: 'single', label: 'Wybór', required: true, options: ['A', 'B'] },
        { id: 'q-free-text-second', type: 'text', label: 'Dodatkowa wypowiedź', required: false },
      ]),
      adminId
    );
    for (let responseIndex = 0; responseIndex < 5; responseIndex += 1) {
      await db.prepare(
        'INSERT INTO survey_votes(survey_id,user_id,answers_json,created_at) VALUES(?,NULL,?,?)'
      ).run(
        mixedFreeTextSurvey.lastInsertRowid,
        JSON.stringify([
          { questionId: 'q-choice-first', answer: 'A' },
          { questionId: 'q-free-text-second', answer: 'FIKCYJNA-ODPOWIEDZ-' + responseIndex },
        ]),
        Math.floor(Date.now() / 1000)
      );
    }

    // Council data is pseudonymized/minimized: no voter lists, respondent text, names, classes, or small-group counts.
    const councilPrivacyState = await request('/api/state', { cookie: councilCookie });
    assert.equal(councilPrivacyState.response.status, 200);
    const councilMixedSurvey = councilPrivacyState.data.surveys.find(item => Number(item.id) === Number(mixedFreeTextSurvey.lastInsertRowid));
    assert.deepEqual(councilMixedSurvey?.votes, {}, 'Samorząd nie może otrzymywać agregatów ankiety zawierającej pytanie otwarte.');
    assert.equal(councilMixedSurvey?.voteCount, 0, 'Samorząd nie może otrzymywać liczby odpowiedzi ankiety z pytaniem otwartym.');
    assert.equal(JSON.stringify(councilPrivacyState.data).includes('FIKCYJNA-ODPOWIEDZ-'), false,
      'Treści odpowiedzi otwartych nie mogą trafić do stanu samorządu.');
    const councilOrdinarySurvey = councilPrivacyState.data.surveys.find(item => Number(item.id) === Number(ordinarySurvey.data.id));
    assert.deepEqual(councilOrdinarySurvey?.votes, {}, 'Samorząd nie powinien otrzymać wyników ankiety przy grupie mniejszej niż pięć osób.');
    assert.deepEqual(councilOrdinarySurvey?.voters, [], 'Samorząd nie może otrzymywać listy głosujących.');
    assert.deepEqual(councilOrdinarySurvey?.classVotes, {}, 'Samorząd nie może otrzymywać wyników rozbitych na klasy.');
    assert.equal(councilOrdinarySurvey?.voteCount, 0, 'Mała grupa powinna być ukryta.');
    const councilEventView = councilPrivacyState.data.events.find(item => Number(item.id) === Number(event.data.id));
    assert.equal(councilEventView?.registrationCount, 0, 'Liczba zapisów mniejsza niż pięć powinna być ukryta przed samorządem.');
    assert.deepEqual(councilEventView?.registrations, [], 'Samorząd nie może otrzymywać danych uczestników wydarzenia.');
    const councilEventWithRegistrationsView = councilPrivacyState.data.events.find(item => Number(item.id) === Number(councilEvent.data.id));
    assert.equal(councilEventWithRegistrationsView?.registrationCount, 5, 'Samorząd może otrzymać wyłącznie zbiorczą liczbę od pięciu zapisów.');
    assert.deepEqual(councilEventWithRegistrationsView?.registrations, [], 'Nawet przy pięciu lub większej liczbie zapisów samorząd nie może otrzymywać wierszy uczestników.');
    const councilStateJson = JSON.stringify(councilPrivacyState.data);
    assert.equal(councilStateJson.includes('Uczeń Testowy A'), false);
    assert.equal(councilStateJson.includes('Uczeń Testowy B'), false);
    const councilFeedbackView = councilPrivacyState.data.feedbackForms.find(item => Number(item.id) === Number(ordinaryFeedbackForm.data.id));
    assert.equal(councilFeedbackView?.results?.responses, 0, 'Mała liczba odpowiedzi formularza powinna być ukryta przed samorządem.');
    assert.deepEqual(councilFeedbackView?.results?.answers, {}, 'Samorząd nie może otrzymywać treści odpowiedzi tekstowych.');
    assert.deepEqual(councilFeedbackView?.results?.responseRows, [], 'Samorząd nie może otrzymywać wierszy respondentów.');
    assert.deepEqual(councilFeedbackView?.results?.classBreakdown, {}, 'Samorząd nie może otrzymywać rozbicia odpowiedzi na klasy.');
    assert.equal(JSON.stringify(councilPrivacyState.data).includes('Więcej miejsc do nauki.'), false,
      'Treść odpowiedzi formularza nie może pojawić się w stanie samorządu.');


    const duplicateFeedbackSubmission = await request(`/api/student/feedback/${feedbackForm.data.id}/submit`, {
      method: 'POST',
      cookie: studentCookieA,
      body: { answers: [{ questionId: 'q-feedback', answer: 'Druga próba.' }] },
    });
    assert.equal(duplicateFeedbackSubmission.response.status, 409, 'Uczeń nie może wysłać drugi raz tego samego formularza.');

    const studentWorkspace = await request('/api/state', { cookie: studentCookieA });
    assert.equal(studentWorkspace.response.status, 200);
    const visibleIdeas = studentWorkspace.data.ideas.filter((idea) =>
      [privateIdeaA.lastInsertRowid, privateIdeaB.lastInsertRowid].map(String).includes(String(idea.id))
    );
    assert.equal(visibleIdeas.length, 2);
    assert.equal(visibleIdeas.find((idea) => String(idea.id) === String(privateIdeaA.lastInsertRowid)).own, true);
    assert.equal(visibleIdeas.find((idea) => String(idea.id) === String(privateIdeaB.lastInsertRowid)).own, false);
    assert.ok(visibleIdeas.every((idea) => !Object.hasOwn(idea, 'userId')));
    assert.ok(studentWorkspace.data.myIdeaIds.map(String).includes(String(privateIdeaA.lastInsertRowid)));
    assert.ok(studentWorkspace.data.myIdeaIds.map(String).includes(String(submittedIdeaRow.id)));
    const submittedIdeaInWorkspace = studentWorkspace.data.ideas.find((idea) => String(idea.id) === String(submittedIdeaRow.id));
    assert.ok(submittedIdeaInWorkspace, 'Wysłany pomysł powinien pojawić się w obszarze ucznia.');
    assert.equal(submittedIdeaInWorkspace.own, true);
    const studentFeedbackForm = studentWorkspace.data.feedbackForms.find((form) => Number(form.id) === Number(feedbackForm.data.id));
    assert.ok(studentFeedbackForm, 'Aktywny formularz powinien być widoczny dla ucznia.');
    assert.equal(studentFeedbackForm.done, true, 'Po wysłaniu formularz powinien być oznaczony jako wypełniony.');
    assert.equal(studentFeedbackForm.points, 0, 'Interfejs powinien ujawniać brak punktów indywidualnych w trybie anonimowym.');
    assert.ok(studentWorkspace.data.submittedFeedbackIds.map(String).includes(String(feedbackForm.data.id)));
    assert.deepEqual(studentFeedbackForm.results.answers, {}, 'Uczeń nie może pobrać treści anonimowych odpowiedzi.');
    assert.equal(studentWorkspace.data.students.length, 0);
    assert.equal(studentWorkspace.data.registrations.length, 0);
    assert.equal(studentWorkspace.data.audit.length, 0);
    assert.equal(JSON.stringify(studentWorkspace.data).includes('PRIVACY-CHECK-DO-NOT-EXPOSE'), false);

    const studentAnonymousSurvey = studentWorkspace.data.surveys.find((item) => Number(item.id) === Number(survey.data.id));
    assert.deepEqual(studentAnonymousSurvey.voters, []);
    assert.deepEqual(studentAnonymousSurvey.classVotes, {});
    assert.equal(studentAnonymousSurvey.points, 0, 'Interfejs powinien ujawniać brak punktów indywidualnych w ankiecie anonimowej.');

    const state = await request('/api/state', { cookie: adminCookie });
    assert.equal(state.response.status, 200, `Panel administratora powinien pobrać dane: ${JSON.stringify(state.data)}`);
    assert.ok(state.data.audit.every((entry) => !Object.hasOwn(entry, 'details_json')), 'Panel nie powinien pobierać kopii danych z details_json dziennika audytowego.');
    const returnedEvent = state.data.events.find((item) => Number(item.id) === Number(event.data.id));
    assert.ok(returnedEvent, 'Wydarzenie powinno być widoczne w panelu.');
    assert.equal(Object.hasOwn(returnedEvent.feedback || {}, 'note'), false, 'Indywidualny komentarz do wydarzenia nie może trafiać do publicznych danych wydarzenia.');
    assert.equal(Number(returnedEvent.registrationCount), 1, 'Panel administratora powinien pokazywać dokładną liczbę zapisów.');
    assert.equal(returnedEvent.registrations.length, 1, 'Panel administratora powinien pokazywać tylko zwycięski zapis przy limicie jednego miejsca.');

    const returnedSurvey = state.data.surveys.find((item) => Number(item.id) === Number(survey.data.id));
    assert.ok(returnedSurvey, 'Ankieta powinna być widoczna w panelu administratora.');
    assert.equal(Number(returnedSurvey.voteCount), 1, 'Panel administratora powinien pokazać zapisany głos.');

    const adminIdea = state.data.ideas.find((idea) => String(idea.id) === String(submittedIdeaRow.id));
    assert.ok(adminIdea, 'Panel administratora powinien pokazać pomysł przesłany przez ucznia.');
    assert.equal(adminIdea.title, 'Pomysł przesłany przez ucznia');

    const adminFeedbackForm = state.data.feedbackForms.find((form) => Number(form.id) === Number(feedbackForm.data.id));
    assert.ok(adminFeedbackForm, 'Panel administratora powinien pokazać opublikowany formularz opinii.');
    assert.equal(Number(adminFeedbackForm.results.responses), 1, 'Panel administratora powinien pokazać jedną odpowiedź.');
    assert.deepEqual(adminFeedbackForm.results.answers['Co warto poprawić?'], ['Więcej spotkań klubów po lekcjach.']);
    assert.deepEqual(adminFeedbackForm.results.responseRows, [], 'W anonimowym formularzu panel administratora nie może ujawniać tożsamości respondentów.');

    assert.equal(Number((await db.prepare('SELECT COUNT(*) AS n FROM feedback_submission_marks WHERE form_id=? AND user_id=?').get(feedbackForm.data.id, studentA)).n), 1);
    const feedbackResponse = await db.prepare('SELECT user_id FROM feedback_responses WHERE form_id=?').get(feedbackForm.data.id);
    assert.equal(feedbackResponse.user_id, null, 'Anonimowa odpowiedź nie może przechowywać identyfikatora ucznia.');
    assert.equal(Number((await db.prepare('SELECT COUNT(*) AS n FROM event_registrations WHERE event_id=?').get(event.data.id)).n), 1);
    const registrationPoints = await db.prepare("SELECT COUNT(*) AS n FROM points_log WHERE action='Zapis na wydarzenie' AND user_id IN (?,?)").get(studentA, studentB);
    assert.equal(Number(registrationPoints.n), 1, 'Punkty za zapis muszą zostać przyznane dokładnie raz.');

    // Hold the event row lock, start a student registration while the event still appears open,
    // then close it before releasing the lock. The waiting registration must observe "closed".
    const closeRaceEvent = await request('/api/admin/events', {
      method: 'POST',
      cookie: adminCookie,
      body: { title: 'Test zamknięcia zapisów', date: '2026-11-21', time: '15:00', place: 'Aula', description: 'Test race condition', capacity: 5 },
    });
    assert.equal(closeRaceEvent.response.status, 201);
    let signalLock;
    const lockReady = new Promise((resolve) => { signalLock = resolve; });
    let releaseLock;
    const lockGate = new Promise((resolve) => { releaseLock = resolve; });
    const closeTransaction = db.transaction(async () => {
      await db.lockEventCapacity(closeRaceEvent.data.id);
      signalLock();
      await lockGate;
      await db.prepare("UPDATE events SET status='closed' WHERE id=?").run(closeRaceEvent.data.id);
    }).immediate();
    await lockReady;
    const registrationWhileClosing = request('/api/student/register', {
      method: 'POST', cookie: studentCookieB, body: { eventId: closeRaceEvent.data.id },
    });
    await new Promise((resolve) => setTimeout(resolve, 100));
    releaseLock();
    await closeTransaction;
    const closedRegistration = await registrationWhileClosing;
    assert.equal(closedRegistration.response.status, 409, 'Zapis rozpoczęty przed zatwierdzeniem zamknięcia musi zostać odrzucony po uzyskaniu blokady.');

    // Two concurrent account activations must produce exactly one winner.
    const activationAttempts = await Promise.all([
      request('/api/register-student', {
        method: 'POST',
        body: { code: 'STU-TEST-003', pin: '741852', email: 'activation-a@example.test', emailConfirm: 'activation-a@example.test' },
      }),
      request('/api/register-student', {
        method: 'POST',
        body: { code: 'STU-TEST-003', pin: '963258', email: 'activation-b@example.test', emailConfirm: 'activation-b@example.test' },
      }),
    ]);
    assert.deepEqual(activationAttempts.map((item) => item.response.status).sort(), [201, 400], 'Dokładnie jedno równoczesne żądanie może aktywować zaproszenie ucznia.');
    const activatedStudent = await db.prepare('SELECT email,pin_hash FROM users WHERE id=?').get(studentC);
    const activationWinner = activationAttempts[0].response.status === 201
      ? { email: 'activation-a@example.test', pin: '741852' }
      : { email: 'activation-b@example.test', pin: '963258' };
    assert.equal(activatedStudent.email, activationWinner.email);
    assert.equal(bcrypt.compareSync(activationWinner.pin, activatedStudent.pin_hash), true, 'PIN musi pochodzić z jedynej zaakceptowanej aktywacji.');

    const activatedEmailLogin = await request('/api/login', {
      method: 'POST',
      body: { role: 'student', identifier: activationWinner.email.toUpperCase(), pin: activationWinner.pin },
    });
    assert.equal(activatedEmailLogin.response.status, 200, 'Po aktywacji uczeń powinien móc logować się przypisanym e-mailem i ustawionym PIN-em.');
    const activatedCodeLogin = await request('/api/login', {
      method: 'POST',
      body: { role: 'student', identifier: 'STU-TEST-003', pin: activationWinner.pin },
    });
    assert.equal(activatedCodeLogin.response.status, 200, 'Po aktywacji indywidualny kod nadal powinien logować do tego samego konta.');
    const activatedStudentCookie = activatedEmailLogin.response.headers.get('set-cookie').split(';', 1)[0];
    const pendingBeforeDeactivation = await queuePinResetForTest(studentC, activationWinner.email);
    const deactivateStudent = await request(`/api/admin/students/${studentC}/active`, {
      method: 'PATCH', cookie: adminCookie, body: { active: false },
    });
    assert.equal(deactivateStudent.response.status, 200);
    const deactivatedQueue = await db.prepare(
      'SELECT status,token_ciphertext,token_iv,token_tag,last_error FROM recovery_mail_queue WHERE id=?'
    ).get(pendingBeforeDeactivation.jobId);
    assert.equal(deactivatedQueue.status, 'failed', 'Dezaktywacja konta musi unieważnić oczekujące wiadomości resetujące.');
    assert.equal(deactivatedQueue.token_ciphertext, null);
    assert.equal(deactivatedQueue.token_iv, null);
    assert.equal(deactivatedQueue.token_tag, null);
    assert.equal(deactivatedQueue.last_error, 'account_deactivated');
    const deactivatedSession = await request('/api/state', { cookie: activatedStudentCookie });
    assert.equal(deactivatedSession.response.status, 401, 'Dezaktywacja konta musi odebrać dostęp istniejącym sesjom.');


    // Legacy automated PIN-reset tokens are rejected; student recovery must use administrator approval.
    const rawResetToken = crypto.randomBytes(32).toString('base64url');
    const tokenHash = crypto.createHash('sha256').update(rawResetToken).digest('hex');
    await db.prepare("INSERT INTO recovery_tokens(token_hash,user_id,purpose,expires_at) VALUES(?,?,'pin_reset',?)")
      .run(tokenHash, studentA, Math.floor(Date.now() / 1000) + 1800);
    const retiredStudentReset = await request('/api/recovery/reset-pin', {
      method: 'POST', body: { token: rawResetToken, pin: '135790' },
    });
    assert.equal(retiredStudentReset.response.status, 400, 'Automatyczny link resetujący PIN ucznia powinien zostać wycofany.');
    const untouchedStudentA = await db.prepare('SELECT pin_hash FROM users WHERE id=?').get(studentA);
    assert.equal(bcrypt.compareSync('123456', untouchedStudentA.pin_hash), true, 'Odrzucony stary token nie może zmienić PIN-u ucznia.');

    // An administrator PIN reset must invalidate active sessions and outstanding email reset links.
    const oldStudentBRecoveryToken = crypto.randomBytes(32).toString('base64url');
    await db.prepare("INSERT INTO recovery_tokens(token_hash,user_id,purpose,expires_at) VALUES(?,?,'pin_reset',?)")
      .run(crypto.createHash('sha256').update(oldStudentBRecoveryToken).digest('hex'), studentB, Math.floor(Date.now() / 1000) + 1800);
    const pendingBeforeAdminReset = await queuePinResetForTest(studentB, 'student-b@example.test');
    const adminReset = await request(`/api/admin/students/${studentB}/reset-pin`, {
      method: 'POST',
      cookie: adminCookie,
      body: {},
    });
    assert.equal(adminReset.response.status, 200, 'Administrator powinien móc zresetować PIN ucznia.');
    const cancelledByAdminReset = await db.prepare(
      'SELECT status,token_ciphertext,token_iv,token_tag,last_error FROM recovery_mail_queue WHERE id=?'
    ).get(pendingBeforeAdminReset.jobId);
    assert.equal(cancelledByAdminReset.status, 'failed', 'Reset PIN-u przez administratora musi unieważnić oczekujące e-maile resetujące.');
    assert.equal(cancelledByAdminReset.token_ciphertext, null);
    assert.equal(cancelledByAdminReset.token_iv, null);
    assert.equal(cancelledByAdminReset.token_tag, null);
    assert.equal(cancelledByAdminReset.last_error, 'admin_pin_reset');
    const resetAudit = await db.prepare(
      "SELECT details_json FROM audit_log WHERE action='reset_pin' AND entity_id=? ORDER BY id DESC LIMIT 1"
    ).get(studentB);
    assert.deepEqual(JSON.parse(resetAudit.details_json), { credentialReset: true }, 'Dziennik audytowy nie może przechowywać szkolnego kodu logowania.');

    const revokedStudentSession = await request('/api/state', { cookie: studentCookieB });
    assert.equal(revokedStudentSession.response.status, 401, 'Reset PIN-u musi unieważnić wszystkie wcześniejsze sesje ucznia.');
    const revokedEmailReset = await request('/api/recovery/reset-pin', {
      method: 'POST',
      body: { token: oldStudentBRecoveryToken, pin: '852741' },
    });
    assert.equal(revokedEmailReset.response.status, 400, 'Reset PIN-u administratora musi unieważnić wcześniejsze linki odzyskiwania.');
    const loginWithAdminIssuedPin = await request('/api/login', {
      method: 'POST',
      body: { role: 'student', code: adminReset.data.loginCode, pin: adminReset.data.pin },
    });
    assert.equal(loginWithAdminIssuedPin.response.status, 200, 'Nowy PIN wydany przez administratora powinien działać.');

    const oldAddressResetToken = crypto.randomBytes(32).toString('base64url');
    await db.prepare("INSERT INTO recovery_tokens(token_hash,user_id,purpose,expires_at) VALUES(?,?,'pin_reset',?)")
      .run(crypto.createHash('sha256').update(oldAddressResetToken).digest('hex'), studentB, Math.floor(Date.now() / 1000) + 1800);
    const pendingBeforeEmailChange = await queuePinResetForTest(studentB, 'student-b@example.test');
    const changedRecoveryEmail = await request(`/api/admin/students/${studentB}/email`, {
      method: 'PATCH',
      cookie: adminCookie,
      body: { email: 'updated-student-b@example.test' },
    });
    assert.equal(changedRecoveryEmail.response.status, 200, 'Administrator powinien móc zmienić e-mail odzyskiwania ucznia.');
    const cancelledByEmailChange = await db.prepare(
      'SELECT status,token_ciphertext,token_iv,token_tag,last_error FROM recovery_mail_queue WHERE id=?'
    ).get(pendingBeforeEmailChange.jobId);
    assert.equal(cancelledByEmailChange.status, 'failed', 'Zmiana adresu odzyskiwania musi unieważnić oczekujące wiadomości na stary adres.');
    assert.equal(cancelledByEmailChange.token_ciphertext, null);
    assert.equal(cancelledByEmailChange.token_iv, null);
    assert.equal(cancelledByEmailChange.token_tag, null);
    assert.equal(cancelledByEmailChange.last_error, 'recovery_email_changed');

    const oldAddressTokenAttempt = await request('/api/recovery/reset-pin', {
      method: 'POST',
      body: { token: oldAddressResetToken, pin: '741852' },
    });
    assert.equal(oldAddressTokenAttempt.response.status, 400, 'Zmiana adresu odzyskiwania musi unieważniać link wysłany na poprzedni adres.');

    // Reversible archive: preserve submitted data, hide archived objects from students,
    // reject student actions while archived, and allow the administrator to restore them.
    // The earlier PIN-reset test deliberately revoked studentCookieA.
    // Authenticate with the unchanged personal PIN; legacy student reset links are disabled.
    const archiveStudentLogin = await request('/api/login', {
      method: 'POST',
      body: { role: 'student', code: 'STU-TEST-001', pin: resetWinner.pin },
    });
    assert.equal(archiveStudentLogin.response.status, 200, 'Uczeń powinien móc zalogować się nowym PIN-em przed testem archiwum.');
    const archiveStudentCookie = archiveStudentLogin.response.headers.get('set-cookie').split(';', 1)[0];
    const archiveSurveyId = (await db.prepare(
      'INSERT INTO surveys(title,questions_json,created_by) VALUES(?,?,?)'
    ).run('Ankieta archiwizacji', JSON.stringify([{ id: 'q1', type: 'single', label: 'Wybór', options: ['Tak', 'Nie'], required: true }]), adminId)).lastInsertRowid;
    await db.prepare('INSERT INTO survey_vote_marks(survey_id,user_id) VALUES(?,?)').run(archiveSurveyId, studentA);
    await db.prepare('INSERT INTO survey_votes(survey_id,user_id,answers_json) VALUES(?,?,?)')
      .run(archiveSurveyId, null, JSON.stringify([{ questionId: 'q1', answer: 'Tak' }]));

    const archiveEventId = (await db.prepare(
      'INSERT INTO events(title,date,time,place,created_by) VALUES(?,?,?,?,?)'
    ).run('Wydarzenie archiwizacji', '2026-12-01', '12:00', 'Aula', adminId)).lastInsertRowid;
    await db.prepare('INSERT INTO event_registrations(event_id,user_id) VALUES(?,?)').run(archiveEventId, studentA);

    const archiveFeedbackId = (await db.prepare(
      'INSERT INTO feedback_forms(title,questions_json,created_by) VALUES(?,?,?)'
    ).run('Formularz archiwizacji', JSON.stringify([{ id: 'q1', type: 'text', label: 'Opinia', required: true }]), adminId)).lastInsertRowid;
    await db.prepare('INSERT INTO feedback_submission_marks(form_id,user_id,created_at) VALUES(?,?,?)')
      .run(archiveFeedbackId, studentA, 0);
    await db.prepare('INSERT INTO feedback_responses(form_id,user_id,rating,answers_json) VALUES(?,?,?,?)')
      .run(archiveFeedbackId, null, null, JSON.stringify([{ questionId: 'q1', answer: 'Testowa odpowiedź' }]));

    const archiveIdeaId = (await db.prepare(
      'INSERT INTO ideas(title,description,category,user_id) VALUES(?,?,?,?)'
    ).run('Pomysł archiwizacji', 'Treść testowego pomysłu', 'Test', studentB)).lastInsertRowid;
    await db.prepare('INSERT INTO idea_supports(idea_id,user_id) VALUES(?,?)').run(archiveIdeaId, studentA);

    const archiveImpactId = (await db.prepare(
      'INSERT INTO impacts(title,status,description,created_by) VALUES(?,?,?,?)'
    ).run('Rezultat archiwizacji', 'ZREALIZOWANY', 'Opis testowego rezultatu', adminId)).lastInsertRowid;

    const archiveItems = [
      { type: 'survey', table: 'surveys', id: archiveSurveyId },
      { type: 'event', table: 'events', id: archiveEventId },
      { type: 'feedback', table: 'feedback_forms', id: archiveFeedbackId },
      { type: 'idea', table: 'ideas', id: archiveIdeaId },
      { type: 'impact', table: 'impacts', id: archiveImpactId },
    ];

    const forbiddenArchive = await request('/api/admin/archive/survey/' + archiveSurveyId, {
      method: 'PATCH',
      cookie: archiveStudentCookie,
      body: { archived: true },
    });
    assert.equal(forbiddenArchive.response.status, 403, 'Uczeń nie może archiwizować danych.');

    for (const item of archiveItems) {
      const archived = await request('/api/admin/archive/' + item.type + '/' + item.id, {
        method: 'PATCH',
        cookie: adminCookie,
        body: { archived: true },
      });
      assert.equal(archived.response.status, 200, 'Administrator powinien móc archiwizować: ' + item.type);
      const stored = await db.prepare('SELECT archived FROM ' + item.table + ' WHERE id=?').get(item.id);
      assert.equal(Number(stored.archived), 1, 'Flaga archiwizacji powinna zostać zapisana dla: ' + item.type);
    }

    const archivedStudentState = await request('/api/state', { cookie: archiveStudentCookie });
    assert.equal(archivedStudentState.response.status, 200);
    assert.equal(archivedStudentState.data.surveys.some(item => Number(item.id) === Number(archiveSurveyId)), false,
      'Uczeń nie powinien widzieć zarchiwizowanej ankiety.');
    assert.equal(archivedStudentState.data.events.some(item => Number(item.id) === Number(archiveEventId)), false,
      'Uczeń nie powinien widzieć zarchiwizowanego wydarzenia.');
    assert.equal(archivedStudentState.data.feedbackForms.some(item => Number(item.id) === Number(archiveFeedbackId)), false,
      'Uczeń nie powinien widzieć zarchiwizowanego formularza.');
    assert.equal(archivedStudentState.data.ideas.some(item => Number(item.id) === Number(archiveIdeaId)), false,
      'Uczeń nie powinien widzieć zarchiwizowanego pomysłu.');
    assert.equal(archivedStudentState.data.impact.some(item => Number(item.id) === Number(archiveImpactId)), false,
      'Uczeń nie powinien widzieć zarchiwizowanego rezultatu.');

    const archivedVoteAttempt = await request('/api/student/vote', {
      method: 'POST', cookie: archiveStudentCookie, body: { surveyId: archiveSurveyId, answers: [{ questionId: 'q1', answer: 'Nie' }] },
    });
    assert.equal(archivedVoteAttempt.response.status, 409, 'Nie można głosować w zarchiwizowanej ankiecie.');
    const archivedEventSignup = await request('/api/student/register', {
      method: 'POST', cookie: archiveStudentCookie, body: { eventId: archiveEventId },
    });
    assert.equal(archivedEventSignup.response.status, 409, 'Nie można zapisać się na zarchiwizowane wydarzenie.');
    const archivedFeedbackSubmit = await request('/api/student/feedback/' + archiveFeedbackId + '/submit', {
      method: 'POST', cookie: archiveStudentCookie, body: { answers: [{ questionId: 'q1', answer: 'Nowa odpowiedź' }] },
    });
    assert.equal(archivedFeedbackSubmit.response.status, 409, 'Nie można wypełnić zarchiwizowanego formularza.');
    const archivedIdeaSupport = await request('/api/student/ideas/' + archiveIdeaId + '/support', {
      method: 'POST', cookie: archiveStudentCookie, body: {},
    });
    assert.equal(archivedIdeaSupport.response.status, 404, 'Nie można poprzeć zarchiwizowanego pomysłu.');

    const adminArchivedState = await request('/api/state', { cookie: adminCookie });
    assert.equal(adminArchivedState.response.status, 200);
    for (const collection of ['surveys', 'events', 'feedbackForms', 'ideas', 'impact']) {
      const record = adminArchivedState.data[collection].find(item =>
        Number(item.id) === Number(collection === 'surveys' ? archiveSurveyId :
          collection === 'events' ? archiveEventId :
          collection === 'feedbackForms' ? archiveFeedbackId :
          collection === 'ideas' ? archiveIdeaId : archiveImpactId));
      assert.ok(record && record.archived, 'Administrator powinien widzieć oznaczony rekord w archiwum: ' + collection);
    }

    // Confirm archived data was not deleted as a side effect.
    assert.equal(Number((await db.prepare('SELECT COUNT(*) AS n FROM survey_vote_marks WHERE survey_id=?').get(archiveSurveyId)).n), 1);
    assert.equal(Number((await db.prepare('SELECT COUNT(*) AS n FROM survey_votes WHERE survey_id=?').get(archiveSurveyId)).n), 1);
    assert.equal(Number((await db.prepare('SELECT COUNT(*) AS n FROM event_registrations WHERE event_id=?').get(archiveEventId)).n), 1);
    assert.equal(Number((await db.prepare('SELECT COUNT(*) AS n FROM feedback_submission_marks WHERE form_id=?').get(archiveFeedbackId)).n), 1);
    assert.equal(Number((await db.prepare('SELECT COUNT(*) AS n FROM feedback_responses WHERE form_id=?').get(archiveFeedbackId)).n), 1);
    assert.equal(Number((await db.prepare('SELECT COUNT(*) AS n FROM idea_supports WHERE idea_id=?').get(archiveIdeaId)).n), 1);

    for (const item of archiveItems) {
      const restored = await request('/api/admin/archive/' + item.type + '/' + item.id, {
        method: 'PATCH',
        cookie: adminCookie,
        body: { archived: false },
      });
      assert.equal(restored.response.status, 200, 'Administrator powinien móc przywrócić: ' + item.type);
      const stored = await db.prepare('SELECT archived FROM ' + item.table + ' WHERE id=?').get(item.id);
      assert.equal(Number(stored.archived), 0, 'Rekord powinien zostać przywrócony: ' + item.type);
    }

    const restoredStudentState = await request('/api/state', { cookie: archiveStudentCookie });
    assert.ok(restoredStudentState.data.surveys.some(item => Number(item.id) === Number(archiveSurveyId)),
      'Przywrócona ankieta powinna wrócić do widoku ucznia.');
    assert.ok(restoredStudentState.data.events.some(item => Number(item.id) === Number(archiveEventId)),
      'Przywrócone wydarzenie powinno wrócić do widoku ucznia.');

    // Account existence must not be disclosed by the login response.
    const pendingStudentCode = 'STU-PENDING-CHECK-001';
    await db.prepare(
      "INSERT INTO users(display_name,role,class_name,email,login_code,pin_hash) VALUES(?,'student',?,?,?,?)"
    ).run('Uczeń nieaktywny test', '1C', null, pendingStudentCode, pinHash);
    const pendingAccountLogin = await request('/api/login', {
      method: 'POST',
      body: { role: 'student', identifier: pendingStudentCode, pin: '123456' },
    });
    const unknownAccountLogin = await request('/api/login', {
      method: 'POST',
      body: { role: 'student', identifier: 'STU-DOES-NOT-EXIST-001', pin: '123456' },
    });
    const lockedStudentCode = 'STU-LOCKED-CHECK-001';
    await db.prepare(
      "INSERT INTO users(display_name,role,class_name,email,login_code,pin_hash,registration_completed_at) VALUES(?,'student',?,?,?,?,?)"
    ).run('Uczeń zablokowany test', '1C', null, lockedStudentCode, pinHash, Math.floor(Date.now() / 1000));
    await db.prepare('UPDATE users SET locked_until=? WHERE login_code=?')
      .run(Math.floor(Date.now() / 1000) + 600, lockedStudentCode);
    const lockedAccountLogin = await request('/api/login', {
      method: 'POST',
      body: { role: 'student', identifier: lockedStudentCode, pin: '123456' },
    });
    assert.equal(pendingAccountLogin.response.status, 401);
    assert.equal(unknownAccountLogin.response.status, 401);
    assert.equal(lockedAccountLogin.response.status, 401);
    assert.deepEqual(pendingAccountLogin.data, unknownAccountLogin.data,
      'Konto nieaktywowane i nieistniejące muszą zwracać identyczną odpowiedź.');
    assert.deepEqual(lockedAccountLogin.data, unknownAccountLogin.data,
      'Konto zablokowane i nieistniejące muszą zwracać identyczną odpowiedź.');

    // A real school network can put the whole cohort behind one IP.
    // Use the production bcrypt cost to keep this a meaningful capacity test.
    const cohortPinHash = await new Promise((resolve, reject) => {
      bcrypt.hash('123456', 12, (error, hash) => error ? reject(error) : resolve(hash));
    });
    // 110 accounts use one shared source IP in 11 waves of 10 realistic requests.
    // The test validates cohort traffic, while respecting the small PostgreSQL pool.
    const loginCohort = [];
    for (let index = 1; index <= 110; index += 1) {
      const suffix = String(index).padStart(3, '0');
      const code = 'STU-LOGIN-BURST-' + suffix;
      await db.prepare(
        "INSERT INTO users(display_name,role,class_name,email,login_code,pin_hash,registration_completed_at) VALUES(?,'student',?,?,?,?,?)"
      ).run('Uczeń logowania testowego ' + suffix, '1B', 'login-burst-' + suffix + '@example.test', code, cohortPinHash, Math.floor(Date.now() / 1000));
      loginCohort.push(code);
    }
    const cohortLoginResponses = [];
    for (let offset = 0; offset < loginCohort.length; offset += 10) {
      const batch = loginCohort.slice(offset, offset + 10);
      cohortLoginResponses.push(...await Promise.all(batch.map((code) => request('/api/login', {
        method: 'POST',
        body: { role: 'student', identifier: code, pin: '123456' },
      }))));
    }
    assert.equal(cohortLoginResponses.length, 110);
    assert.ok(cohortLoginResponses.every((item) => item.response.status === 200),
      'Wszystkie 110 poprawnych logowań z jednego IP muszą przejść bez odpowiedzi 429.');

    // The same shared-IP condition must permit 110 first-time activations in controlled waves.
    const registrationCohort = [];
    for (let index = 1; index <= 110; index += 1) {
      const suffix = String(index).padStart(3, '0');
      const code = 'STU-REGISTER-BURST-' + suffix;
      await db.prepare(
        "INSERT INTO users(display_name,role,class_name,email,login_code,pin_hash) VALUES(?,'student',?,?,?,?)"
      ).run('Uczeń aktywacji testowej ' + suffix, '1B', null, code, pinHash);
      registrationCohort.push({ code, email: 'register-burst-' + suffix + '@example.test' });
    }
    const cohortRegistrationResponses = [];
    for (let offset = 0; offset < registrationCohort.length; offset += 10) {
      const batch = registrationCohort.slice(offset, offset + 10);
      cohortRegistrationResponses.push(...await Promise.all(batch.map(({ code, email }) => request('/api/register-student', {
        method: 'POST',
        body: { code, pin: '654321', email, emailConfirm: email },
      }))));
    }
    assert.equal(cohortRegistrationResponses.length, 110);
    assert.ok(cohortRegistrationResponses.every((item) => item.response.status === 201),
      'Wszystkie 110 poprawnych aktywacji z jednego IP muszą przejść bez odpowiedzi 429.');


    // Revoking council membership invalidates the role session and restores normal student permissions.
    const councilRevocation = await request('/api/admin/students/' + councilStudent + '/council-role', {
      method: 'PATCH', cookie: adminCookie, body: { enabled: false },
    });
    assert.equal(councilRevocation.response.status, 200);
    const revokedCouncilSession = await request('/api/state', { cookie: councilCookie });
    assert.equal(revokedCouncilSession.response.status, 401, 'Odebranie roli musi unieważnić sesję samorządu.');
    const postRevocationLogin = await request('/api/login', {
      method: 'POST', body: { role: 'student', identifier: 'STU-TEST-004', pin: '123456' },
    });
    assert.equal(postRevocationLogin.response.status, 200);
    assert.equal(postRevocationLogin.data.user.role, 'student', 'Po odebraniu roli konto powinno wrócić do poziomu ucznia.');
    const revokedStudentCookie = postRevocationLogin.response.headers.get('set-cookie').split(';', 1)[0];
    const revokedStudentCannotManage = await request('/api/admin/events', {
      method: 'POST', cookie: revokedStudentCookie,
      body: { title: 'Po odebraniu roli', date: '2026-12-12', time: '15:00', place: 'Aula' },
    });
    assert.equal(revokedStudentCannotManage.response.status, 403);
    const finalAdminStateForRoles = await request('/api/state', { cookie: adminCookie });
    const revokedStudent = finalAdminStateForRoles.data.students.find(item => Number(item.id) === Number(councilStudent));
    assert.equal(Number(revokedStudent?.councilMember), 0, 'Administrator powinien widzieć odebraną rolę.');
    

    // Pending accounts cannot be promoted; disabling an account revokes council membership permanently.
    const pendingCouncilGrant = await request('/api/admin/students/' + pendingStudent + '/council-role', {
      method: 'PATCH', cookie: adminCookie, body: { enabled: true },
    });
    assert.equal(pendingCouncilGrant.response.status, 409, 'Nieaktywowane konto nie może otrzymać roli samorządu.');

    const councilRegrant = await request('/api/admin/students/' + councilStudent + '/council-role', {
      method: 'PATCH', cookie: adminCookie, body: { enabled: true },
    });
    assert.equal(councilRegrant.response.status, 200);
    const councilBeforeDeactivation = await request('/api/login', {
      method: 'POST', body: { role: 'student', identifier: 'STU-TEST-004', pin: '123456' },
    });
    assert.equal(councilBeforeDeactivation.data.user.role, 'council');
    const councilCookieBeforeDeactivation = councilBeforeDeactivation.response.headers.get('set-cookie').split(';', 1)[0];
    const deactivateCouncilAccount = await request('/api/admin/students/' + councilStudent + '/active', {
      method: 'PATCH', cookie: adminCookie, body: { active: false },
    });
    assert.equal(deactivateCouncilAccount.response.status, 200);
    const inactiveMembership = await db.prepare('SELECT active,revoked_at FROM council_memberships WHERE user_id=?').get(councilStudent);
    assert.equal(Number(inactiveMembership.active), 0, 'Dezaktywacja konta musi automatycznie odebrać członkostwo samorządu.');
    assert.ok(Number(inactiveMembership.revoked_at) > 0);
    const inactiveCouncilSession = await request('/api/state', { cookie: councilCookieBeforeDeactivation });
    assert.equal(inactiveCouncilSession.response.status, 401, 'Dezaktywacja musi unieważnić sesję członka samorządu.');
    const reactivateCouncilAccount = await request('/api/admin/students/' + councilStudent + '/active', {
      method: 'PATCH', cookie: adminCookie, body: { active: true },
    });
    assert.equal(reactivateCouncilAccount.response.status, 200);
    const ordinaryAfterReactivation = await request('/api/login', {
      method: 'POST', body: { role: 'student', identifier: 'STU-TEST-004', pin: '123456' },
    });
    assert.equal(ordinaryAfterReactivation.data.user.role, 'student',
      'Ponowna aktywacja konta nie może samoczynnie przywrócić odebranych uprawnień samorządu.');

  } finally {
    if (httpServer) await new Promise((resolve) => httpServer.close(resolve));
    await db.close();
  }
});
