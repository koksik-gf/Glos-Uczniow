const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const htmlPath = path.join(__dirname, '..', 'public', 'index.html');
const html = fs.readFileSync(htmlPath, 'utf8');
const scripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].map(match => match[1]).filter(s => s.trim());
if (!scripts.length) throw new Error('Nie znaleziono skryptu interfejsu.');
for (let i = 0; i < scripts.length; i++) new vm.Script(scripts[i], { filename: `${htmlPath}#script-${i + 1}` });
for (const expected of ['name="viewport"', 'name="theme-color"', 'function renderLogin()', 'async function checkServer()', 'Zapomniałem hasła / PIN-u', 'Zapomniałem kodu ucznia', 'Zarejestruj się', 'Pamiętaj mnie na tym urządzeniu', 'function openStudentRegistration()', 'function renderPinResetView(token)', 'prefers-reduced-motion', '/* GŁOS UCZNIÓW — Visual System v8 */', '--shadow-card:', '@media(display-mode:standalone)', 'safe-area-inset-top', '.mobile-nav button.active .mobile-nav-icon', 'Zaloguj się adresem e-mail i swoim PIN-em.']) {
  if (!html.includes(expected)) throw new Error(`Brakuje ustawienia interfejsu: ${expected}`);
}
if (html.includes('1A-9131-A') || html.includes('7B-4829-X') || html.includes('1111')) throw new Error('Znaleziono przykładowe dane logowania.');
if (/Skonfiguruj dodatkowe zabezpieczenie|Klucz konfiguracji \(TOTP\)|adminMfaCode|renderAdminMfaSetup|manageAdminMfa/.test(html)) throw new Error('W interfejsie pozostał nieużywany etap MFA administratora.');
console.log(`OK: sprawdzono składnię ${scripts.length} skryptu/skryptów i podstawowe wymagania strony responsywnej.`);
