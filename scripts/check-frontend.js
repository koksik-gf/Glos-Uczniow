const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const htmlPath = path.join(__dirname, '..', 'public', 'index.html');
const html = fs.readFileSync(htmlPath, 'utf8');
const scripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].map(match => match[1]).filter(s => s.trim());
if (!scripts.length) throw new Error('Nie znaleziono skryptu interfejsu.');
for (let i = 0; i < scripts.length; i++) new vm.Script(scripts[i], { filename: `${htmlPath}#script-${i + 1}` });
for (const expected of ['name="viewport"', 'name="theme-color"', 'function renderLogin()', 'async function checkServer()', 'Nie pamiętam PIN-u', 'Zapomniałem kodu ucznia', 'Zarejestruj się', 'Pamiętaj mnie na tym urządzeniu', 'E-mail administratora', 'Zaloguj się na konto administratora.', 'Kod ucznia lub e-mail', 'Zaloguj się na swoje konto ucznia, aby być na bieżąco.', 'Wpisz dane swojego konta. Zgłoszenie trafi do administratora szkoły do weryfikacji. Nie wpisuj tutaj adresu e-mail.', 'function openStudentRegistration()', 'function renderPinResetView(token)', 'prefers-reduced-motion', 'class="auth-layout"', 'class="auth-story"', 'class="auth-content"', 'function togglePinVisibility()', 'function showLoginMessage(', 'id="pinVisibility"', 'id="loginMessage"', 'id="loginSubmitButton"', 'aria-live="assertive"', 'AUTH REFRESH v9', 'function newEvent()', 'function createEvent(e)', 'eventCreateForm', 'id="ed" type="date"', 'id="eh" type="time"', 'aria-live="polite"', 'function eventsPage()', 'function setEventFilter(value)', 'Moje zapisy']) {
  if (!html.includes(expected)) throw new Error(`Brakuje ustawienia interfejsu: ${expected}`);
}
if (html.includes('1A-9131-A') || html.includes('7B-4829-X') || html.includes('1111')) throw new Error('Znaleziono przykładowe dane logowania.');
const loginHandlerStart = html.indexOf('async function login(e)');
const loginHandlerEnd = html.indexOf('async function checkServer()', loginHandlerStart);
if (loginHandlerStart < 0 || loginHandlerEnd <= loginHandlerStart) {
  throw new Error('Frontend login check failed: login handler boundaries are missing.');
}
const loginHandler = html.slice(loginHandlerStart, loginHandlerEnd);
for (const expected of ['loginPending', 'form.reportValidity()', 'setLoginBusy(true)', 'showLoginMessage(', 'finally {']) {
  if (!loginHandler.includes(expected)) throw new Error('Frontend login check failed: missing ' + expected);
}
if (loginHandler.includes('setUiError(') || loginHandler.includes('alert(')) {
  throw new Error('Frontend login check failed: login errors must be shown inline, not in browser alerts.');
}
const authStyleStart = html.indexOf('/* AUTH REFRESH v9');
const authStyleEnd = html.indexOf('</style>', authStyleStart);
const authStyles = authStyleStart >= 0 && authStyleEnd > authStyleStart ? html.slice(authStyleStart, authStyleEnd) : '';
for (const expected of ['.auth-layout{', '@media(max-width:760px)', '@media(max-width:420px)', '.auth-message[hidden]', '.auth-control:focus']) {
  if (!authStyles.includes(expected)) throw new Error('Frontend login design check failed: missing responsive/authentication style ' + expected);
}
const finishingStyleStart = html.indexOf('/* INTERFACE FINISHING DETAILS v10');
const finishingStyleEnd = html.indexOf('</style>', finishingStyleStart);
const finishingStyles = finishingStyleStart >= 0 && finishingStyleEnd > finishingStyleStart
  ? html.slice(finishingStyleStart, finishingStyleEnd)
  : '';
for (const expected of ['button:focus-visible,a:focus-visible', '@media(max-width:760px){.auth-control{font-size:16px}}', '.card:has(.table)', '.modalbox{max-width:100%']) {
  if (!finishingStyles.includes(expected)) throw new Error('Frontend responsive polish check failed: missing ' + expected);
}

if (html.includes("navItem('registrations','Zapisy na wydarzenia')") || html.includes("['dash','surveys','ideas','registrations','feedback','impact']")) throw new Error('Wydarzenia i zapisy muszą być jednym modułem nawigacji.');
if (html.includes('onsubmit="createEvent(event)"')) throw new Error('Formularz wydarzeń powinien używać jawnego obsługiwacza submit.');
if (!html.includes('addEventListener("submit",createEvent)')) throw new Error('Formularz wydarzeń musi mieć jawnie podpięty submit.');

if (!html.includes('nie gwarantuje pełnej anonimowości') && !html.includes('nie jest gwarancją pełnej anonimowości')) {
  throw new Error('Frontend privacy check failed: limited-linkability mode must explain its limits.');
}
if (!html.includes('osobny znacznik udziału z ID konta') || !html.includes('bez dokładnego czasu')) {
  throw new Error('Frontend privacy check failed: limited-linkability mode must disclose its separate participation marker and reduced timestamp precision.');
}
if (!html.includes('OGRANICZONE POWIĄZANIE')) {
  throw new Error('Frontend privacy check failed: surveys must not be labelled as fully anonymous.');
}
if (!html.includes('nie jest gwarancją pełnej anonimowości') && !html.includes('nie gwarantuje pełnej anonimowości')) {
  throw new Error('Frontend privacy check failed: limits of anonymity must be disclosed.');
}
if (!html.includes("state.role==='admin'?'Administrator':state.role==='council'?'Samorząd':esc(state.student.name)")) {
  throw new Error('Frontend security check failed: student name in the layout must be HTML-escaped.');
}
if (!html.includes("rootAdmin?'PANEL ADMINISTRATORA':admin?'PANEL SAMORZĄDU':'GŁOS UCZNIÓW'")) throw new Error('Council events page must identify the Samorząd panel separately from the administrator panel.');
if (!html.includes('Zapisy są prezentowane wyłącznie zbiorczo.')) throw new Error('Council events page must explain that registrations are shown only as aggregates.');
if (!html.includes('Lista osób zapisanych jest dostępna wyłącznie administratorowi.')) throw new Error('Council events page must reserve participant identities for administrators.');
if (!html.includes('<b>${esc(k)}</b>')) {
  throw new Error('Frontend security check failed: feedback class names must be HTML-escaped.');
}
if (!html.includes("${esc(Object.entries(s.votes||{}).sort((a,b)=>b[1]-a[1])[0]?.[0]||'—')}")) {
  throw new Error('Frontend security check failed: the most common anonymous survey answer must be HTML-escaped.');
}
if (!html.includes('Object.entries(s.classVotes||{}).map(([k,v])=>`<div class="item"><div class="row"><b>${esc(k)}</b>')) {
  throw new Error('Frontend security check failed: survey class names must be HTML-escaped.');
}
if (!html.includes('Object.entries(s.classVotes||{}).map(([k,v])=>`<div class="row" style="padding:7px 0"><span>${esc(k)}</span>')) {
  throw new Error('Frontend security check failed: anonymous survey class names must be HTML-escaped.');
}

const rendererStart = html.indexOf('function render(){');
const rendererEnd = html.indexOf('function renderPinResetView(token)', rendererStart);
if (rendererStart < 0 || rendererEnd <= rendererStart) {
  throw new Error('Frontend router check failed: the role-aware render() function is missing.');
}
const renderer = html.slice(rendererStart, rendererEnd);
for (const required of [
  "if(state.role==='admin')",
  "else if(state.role==='council')",
  "else{",
  "'pin-recovery':pinRecoveryPage",
  'councilPages',
  'studentPages',
  "document.getElementById('root').innerHTML=content",
]) {
  if (!renderer.includes(required)) throw new Error('Frontend router check failed: missing ' + required);
}
for (const required of ['function adminDashboard()', 'function studentsPage()', 'function pinRecoveryPage()', 'function surveysPage()', 'function eventsPage()', 'function feedbackPage()', 'function ideasPage()', 'function impactPage()', 'function profilePage()']) {
  if (!html.includes(required)) throw new Error('Frontend router check failed: missing page component ' + required);
}

const serverPath = path.join(__dirname, '..', 'server.js');
const server = fs.readFileSync(serverPath, 'utf8');
const envExample = fs.readFileSync(path.join(__dirname, '..', '.env.example'), 'utf8');

const manifestPath = path.join(__dirname, '..', 'public', 'manifest.webmanifest');
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
if (manifest.name !== 'Głos Uczniów — SLO7' || manifest.start_url !== '/' || manifest.scope !== '/' || manifest.display !== 'standalone') {
  throw new Error('PWA manifest must identify Głos Uczniów and use a standalone root scope.');
}
for (const requiredSize of ['192x192', '512x512']) {
  if (!manifest.icons.some(icon => icon.sizes === requiredSize && icon.type === 'image/png')) {
    throw new Error('PWA manifest must include a PNG icon sized ' + requiredSize + '.');
  }
}
for (const iconPath of ['public/icons/icon-192.png', 'public/icons/icon-512.png', 'public/icons/apple-touch-icon.png']) {
  if (!fs.existsSync(path.join(__dirname, '..', iconPath))) throw new Error('Missing PWA icon: ' + iconPath);
}
const serviceWorker = fs.readFileSync(path.join(__dirname, '..', 'public', 'sw.js'), 'utf8');
for (const expected of ["url.pathname.startsWith('/api/')", "url.searchParams.has('reset')", "self.clients.claim()"]) {
  if (!serviceWorker.includes(expected)) throw new Error('PWA service worker is missing privacy/safety rule: ' + expected);
}
for (const expected of ['href="/manifest.webmanifest"', 'apple-mobile-web-app-capable', 'apple-touch-icon', "navigator.serviceWorker.register('/sw.js'"]) {
  if (!html.includes(expected)) throw new Error('PWA frontend is missing required installation metadata: ' + expected);
}

if (!server.includes('reportOnly: true')) throw new Error('CSP powinna być włączona przynajmniej w trybie Report-Only.');
if (!server.includes("reportUri: ['/api/security/csp-report']")) throw new Error('CSP Report-Only musi wysyłać raporty do własnego endpointu.');
if (!server.includes("app.post('/api/security/csp-report'")) throw new Error('Brakuje odbiornika raportów CSP.');
if (!server.includes("limit: '16kb'")) throw new Error('Raporty CSP muszą mieć ograniczony rozmiar żądania.');
if (!server.includes("normalizeCspReports(req.body)") || !server.includes('res.status(204).end()')) throw new Error('Odbiornik CSP musi normalizować i bezpiecznie kończyć raporty.');
const cspReporter = fs.readFileSync(path.join(__dirname, '..', 'lib', 'csp-report.js'), 'utf8');
if (!cspReporter.includes('MAX_REPORTS_PER_REQUEST') || !cspReporter.includes('DIRECTIVE_PATTERN')) throw new Error('Brakuje limitowania i walidacji raportów CSP.');

if (!server.includes("anonymous ? 0 : Math.floor(Date.now() / 1000)")) throw new Error('Privacy check failed: anonymous participation markers must not store precise timestamps.');
if (!server.includes('if (!anonymous) {\n        await addPoints')) throw new Error('Privacy check failed: anonymous submissions must not create account-linked points.');
if (!server.includes('if (!anonymous) {\n        await addPoints') || !server.includes("logAudit(req.user.id, 'voted'")) throw new Error('Privacy check failed: non-anonymous audit trail must remain explicit.');
const adminSetup = fs.readFileSync(path.join(__dirname, 'setup-admin.js'), 'utf8');
const adminRotation = fs.readFileSync(path.join(__dirname, 'set-admin-credentials.js'), 'utf8');
if (!adminSetup.includes('password.length < 12') || !adminRotation.includes('password.length < 12')) {
  throw new Error('Security check failed: admin setup and credential rotation must require a 12-character password.');
}
if (!html.includes("name=\"${admin?'password':'pin'}\"") || !html.includes('pattern="[0-9]{6,12}"')) {
  throw new Error('Frontend security check failed: administrator must receive a password field while students retain numeric PINs.');
}
if (!server.includes('adminPassword.length < 6') || !server.includes('!/^\\d{6,12}$/.test(studentPin)')) {
  throw new Error('Backend security check failed: administrator password and student PIN validation must remain distinct.');
}
if (!server.includes('configuredPassword.length < 12') || !server.includes('BOOTSTRAP_ADMIN_PASSWORD')) {
  throw new Error('Backend security check failed: bootstrap administrator password must require 12–128 characters.');
}
const mutatingRoutes = [...server.matchAll(/app\.(post|put|patch|delete)\(['"](\/api\/[^'"]+)['"],([\s\S]*?)=>\s*\{/g)];
const adminPermissionForRoute = (route) => {
  if (route.startsWith('/api/admin/pin-recovery')) return 'accounts:manage';
  if (route.startsWith('/api/admin/students')) return 'accounts:manage';
  if (route.startsWith('/api/admin/surveys')) return 'surveys:manage';
  if (route.startsWith('/api/admin/events')) return 'events:manage';
  if (route.startsWith('/api/admin/feedback')) return 'feedback:manage';
  if (route.startsWith('/api/admin/archive')) return 'content:archive';
  if (route.startsWith('/api/admin/ideas')) return 'ideas:manage';
  if (route.startsWith('/api/admin/impact')) return 'impact:manage';
  return null;
};
for (const [, method, route, middleware] of mutatingRoutes) {
  if (route.startsWith('/api/admin/')) {
    const permission = adminPermissionForRoute(route);
    if (!permission) throw new Error('Security check failed: ' + method.toUpperCase() + ' ' + route + ' has no declared permission mapping.');
    const permissionGuard = "requirePermission('" + permission + "')";
    for (const required of ['auth', permissionGuard, 'sameOrigin', 'writeLimiter']) {
      if (!middleware.includes(required)) throw new Error('Security check failed: ' + method.toUpperCase() + ' ' + route + ' must include ' + required + '.');
    }
  } else if (route.startsWith('/api/student/')) {
    for (const required of ['auth', "requirePermission('student:participate')", 'sameOrigin', 'writeLimiter']) {
      if (!middleware.includes(required)) throw new Error('Security check failed: ' + method.toUpperCase() + ' ' + route + ' must include ' + required + '.');
    }
  } else if (route === '/api/logout') {
    for (const required of ['auth', 'sameOrigin', 'writeLimiter']) {
      if (!middleware.includes(required)) throw new Error('Security check failed: POST ' + route + ' must include ' + required + '.');
    }
  }
}
if (!server.includes("UPDATE council_memberships SET active=0,revoked_at=? WHERE user_id=? AND active=1") ||
    !server.includes("db.isPostgres ? ' FOR UPDATE' : ''")) {
  throw new Error('Security check failed: deactivating an account must revoke council membership under the user-row lock.');
}
const permissionModule = fs.readFileSync(path.join(__dirname, '..', 'lib', 'permissions.js'), 'utf8');
for (const required of ["admin: Object.freeze(['*'])", "'events:manage'", "'surveys:manage'", "'feedback:manage'", "'ideas:manage'", "'impact:manage'", "'student:participate'"]) {
  if (!permissionModule.includes(required)) throw new Error('RBAC check failed: missing permission declaration ' + required);
}
const dockerIgnore = fs.readFileSync(path.join(__dirname, '..', '.dockerignore'), 'utf8');
for (const required of ['.env', '.env.*', '!.env.example', 'data/', 'backups/', '*.dump', '*.sqlite', '.git/', 'node_modules/']) {
  if (!dockerIgnore.includes(required)) {
    throw new Error(`Docker security check failed: .dockerignore must exclude ${required}.`);
  }
}

for (const forbidden of [
  'function renderAdminMfaSetup(data)',
  'function renderAdminMfaChallenge()',
  'function renderAdminRecoveryCodes(',
  'function manageAdminMfa()',
  'async function completeAdminMfa(e)',
  'Skonfiguruj dodatkowe zabezpieczenie',
  'Klucz konfiguracji (TOTP)',
  'Kod z aplikacji uwierzytelniającej',
  'Zarządzaj MFA',
  'TOTP',
]) {
  if (html.includes(forbidden)) throw new Error('Frontend login simplification check failed: leftover authenticator UI: ' + forbidden);
}
for (const forbidden of [
  "app.post('/api/login/mfa'",
  "app.get('/api/admin/mfa/status'",
  "app.post('/api/admin/mfa/recovery-codes/regenerate'",
  'ADMIN_MFA_SETUP_REQUIRED',
  'mfaSetupRequired',
  'mfaRequired',
]) {
  if (server.includes(forbidden)) throw new Error('Backend login simplification check failed: leftover MFA enforcement: ' + forbidden);
}
if (!server.includes("if (roleIn === 'admin')") ||
    !server.includes("DELETE FROM admin_mfa_challenges WHERE user_id=?") ||
    !server.includes("DELETE FROM admin_mfa_recovery_codes WHERE user_id=?") ||
    !server.includes("DELETE FROM admin_mfa WHERE user_id=?")) {
  throw new Error('Backend login simplification check failed: old administrator MFA material must be cleaned after a successful PIN login.');
}
if (!server.includes('const persistent = !mustChangePin && effectiveRole === \'student\' && rememberMe === true') || !server.includes('!mustChangePin')) {
  throw new Error('Backend MFA check failed: Remember me must never create a long-lived administrator session.');
}
for (const expected of [
  "process.env.RECOVERY_EMAIL_PROVIDER || 'smtp'",
  'SMTP_HOST',
  'SMTP_PASS',
  'processPinRecoveryMailQueue',
  '72 * 60 * 60 * 1000',
  'manual-pin-request',
  'pin_recovery_requests',
  'pin_recovery_credentials',
  'must_change_pin',
  "requirePermission('accounts:manage')",
  'PIN_CHANGE_REQUIRED',
]) {
  if (!server.includes(expected)) throw new Error('Manual PIN recovery security check failed: missing ' + expected);
}
if (!envExample.includes('SMTP_HOST=smtp.gmail.com') || !envExample.includes('SMTP_PORT=465') || !envExample.includes('SMTP_SECURE=true')) {
  throw new Error('Manual PIN recovery must use the documented Gmail SMTP configuration.');
}
if (server.includes('createBrevoMailer') || server.includes('BREVO_API_KEY')) {
  throw new Error('Manual PIN recovery must not depend on Brevo.');
}
for (const expected of ['function renderTemporaryPinChangeView(', 'function pinRecoveryPage()', 'Odzyskiwanie PIN-ów', 'Zatwierdź i wyślij tymczasowy PIN', 'Nie pamiętam PIN-u']) {
  if (!html.includes(expected)) throw new Error('Manual PIN recovery frontend check failed: missing ' + expected);
}

for (const expected of [
  'function mobileAccountPanel()',
  'class="mobile-account-panel"',
  'class="mobile-account-actions"',
  'sidebar-account',
  'mobile-more-menu',
  'function toggleMobileMore()',
  'max-width:800px;margin-inline:auto',
  'PODGLĄD UCZNIA',
]) {
  if (!html.includes(expected)) throw new Error('Mobile account/navigation redesign check failed: missing ' + expected);
}
console.log(`OK: sprawdzono składnię ${scripts.length} skryptu/skryptów i podstawowe wymagania strony responsywnej.`);
