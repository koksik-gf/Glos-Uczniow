process.env.NODE_ENV = 'test';
const configureIsolatedTestDatabase = require('./test-database-guard');
configureIsolatedTestDatabase();
process.env.APP_SECRET = process.env.APP_SECRET || 'test-only-secret-32-characters-long';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const bcrypt = require('bcryptjs');
const { test } = require('node:test');
const db = require('../db');
const { app } = require('../server');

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

    async function request(path, { method = 'GET', body, cookie } = {}) {
      const headers = { Origin: base };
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

    async function login(role, code) {
      const { response, data } = await request('/api/login', {
        method: 'POST',
        body: { role, code, pin: '123456' },
      });
      assert.equal(response.status, 200, `Logowanie ${role} powinno się udać: ${JSON.stringify(data)}`);
      const setCookie = response.headers.get('set-cookie');
      assert.ok(setCookie, 'Serwer powinien wystawić cookie sesyjne.');
      return setCookie.split(';', 1)[0];
    }

    const adminCookie = await login('admin', 'ADM-TEST-001');
    const studentCookieA = await login('student', 'STU-TEST-001');
    const studentCookieB = await login('student', 'STU-TEST-002');

    const forbidden = await request('/api/admin/surveys', {
      method: 'POST',
      cookie: studentCookieA,
      body: { title: 'Nieuprawniona ankieta' },
    });
    assert.equal(forbidden.response.status, 403, 'Uczeń nie może tworzyć ankiet administratora.');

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
    const duplicateVote = await request('/api/student/vote', { method: 'POST', cookie: studentCookieA, body: voteBody });
    assert.equal(duplicateVote.response.status, 409, 'Drugie głosowanie tego samego ucznia musi zostać zablokowane.');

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
    const eventFeedback = await request('/api/student/event-feedback', {
      method: 'POST',
      cookie: studentCookieA,
      body: { eventId: event.data.id, rating: 5, note: 'PRIVACY-CHECK-DO-NOT-EXPOSE' },
    });
    assert.equal(eventFeedback.response.status, 200);

    const privateIdeaA = await db.prepare(
      "INSERT INTO ideas(title,description,category,user_id) VALUES(?,?,?,?)"
    ).run('Pomysł A', 'Test prywatności', 'Test', studentA);
    const privateIdeaB = await db.prepare(
      "INSERT INTO ideas(title,description,category,user_id) VALUES(?,?,?,?)"
    ).run('Pomysł B', 'Test prywatności', 'Test', studentB);

    const studentWorkspace = await request('/api/state', { cookie: studentCookieA });
    assert.equal(studentWorkspace.response.status, 200);
    const visibleIdeas = studentWorkspace.data.ideas.filter((idea) =>
      [privateIdeaA.lastInsertRowid, privateIdeaB.lastInsertRowid].map(String).includes(String(idea.id))
    );
    assert.equal(visibleIdeas.length, 2);
    assert.equal(visibleIdeas.find((idea) => String(idea.id) === String(privateIdeaA.lastInsertRowid)).own, true);
    assert.equal(visibleIdeas.find((idea) => String(idea.id) === String(privateIdeaB.lastInsertRowid)).own, false);
    assert.ok(visibleIdeas.every((idea) => !Object.hasOwn(idea, 'userId')));
    assert.deepEqual(studentWorkspace.data.myIdeaIds.map(String), [String(privateIdeaA.lastInsertRowid)]);
    assert.equal(studentWorkspace.data.students.length, 0);
    assert.equal(studentWorkspace.data.registrations.length, 0);
    assert.equal(studentWorkspace.data.audit.length, 0);
    assert.equal(JSON.stringify(studentWorkspace.data).includes('PRIVACY-CHECK-DO-NOT-EXPOSE'), false);

    const studentAnonymousSurvey = studentWorkspace.data.surveys.find((item) => Number(item.id) === Number(survey.data.id));
    assert.deepEqual(studentAnonymousSurvey.voters, []);
    assert.deepEqual(studentAnonymousSurvey.classVotes, {});

    const state = await request('/api/state', { cookie: adminCookie });
    assert.equal(state.response.status, 200, `Panel administratora powinien pobrać dane: ${JSON.stringify(state.data)}`);
    const returnedEvent = state.data.events.find((item) => Number(item.id) === Number(event.data.id));
    assert.ok(returnedEvent, 'Wydarzenie powinno być widoczne w panelu.');
    assert.equal(Object.hasOwn(returnedEvent.feedback || {}, 'note'), false, 'Indywidualny komentarz do wydarzenia nie może trafiać do publicznych danych wydarzenia.');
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

    // Two simultaneous requests using one reset token must result in exactly one successful reset.
    const rawResetToken = crypto.randomBytes(32).toString('base64url');
    const tokenHash = crypto.createHash('sha256').update(rawResetToken).digest('hex');
    await db.prepare("INSERT INTO recovery_tokens(token_hash,user_id,purpose,expires_at) VALUES(?,?,'pin_reset',?)")
      .run(tokenHash, studentA, Math.floor(Date.now() / 1000) + 1800);
    const resetAttempts = await Promise.all([
      request('/api/recovery/reset-pin', { method: 'POST', body: { token: rawResetToken, pin: '135790' } })
        .then((result) => ({ ...result, pin: '135790' })),
      request('/api/recovery/reset-pin', { method: 'POST', body: { token: rawResetToken, pin: '246810' } })
        .then((result) => ({ ...result, pin: '246810' })),
    ]);
    assert.deepEqual(resetAttempts.map((item) => item.response.status).sort(), [200, 400], 'Jednorazowy token resetowania PIN-u może zostać wykorzystany tylko raz.');
    const resetWinner = resetAttempts.find((item) => item.response.status === 200);
    const resetAccount = await db.prepare('SELECT pin_hash FROM users WHERE id=?').get(studentA);
    assert.equal(bcrypt.compareSync(resetWinner.pin, resetAccount.pin_hash), true, 'Zapisany PIN musi pochodzić z jedynego udanego resetu.');
  } finally {
    if (httpServer) await new Promise((resolve) => httpServer.close(resolve));
    await db.close();
  }
});
