const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const htmlPath = path.join(__dirname, '..', 'public', 'index.html');
const html = fs.readFileSync(htmlPath, 'utf8');
const scripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].map(match => match[1]).filter(s => s.trim());
if (!scripts.length) throw new Error('Nie znaleziono skryptu interfejsu.');
for (let i = 0; i < scripts.length; i++) new vm.Script(scripts[i], { filename: `${htmlPath}#script-${i + 1}` });
for (const expected of ['name="viewport"', 'name="theme-color"', 'function renderLogin()', 'async function checkServer()', 'Zapomniałem hasła / PIN-u', 'Zapomniałem kodu ucznia', 'Zarejestruj się', 'Pamiętaj mnie na tym urządzeniu', 'function openStudentRegistration()', 'function renderPinResetView(token)', 'prefers-reduced-motion', 'function newEvent()', 'function createEvent(e)', 'eventCreateForm', 'type="date"', 'type="time"', 'type="date"', 'type="time"', 'aria-live="polite"', 'function eventsPage()', 'function setEventFilter(value)', 'Moje zapisy']) {
  if (!html.includes(expected)) throw new Error(`Brakuje ustawienia interfejsu: ${expected}`);
}
if (html.includes('1A-9131-A') || html.includes('7B-4829-X') || html.includes('1111')) throw new Error('Znaleziono przykładowe dane logowania.');
if (html.includes("navItem('registrations','Zapisy na wydarzenia')") || html.includes("['dash','surveys','ideas','registrations','feedback','impact']")) throw new Error('Wydarzenia i zapisy muszą być jednym modułem nawigacji.');
if (html.includes('onsubmit="createEvent(event)"')) throw new Error('Formularz wydarzeń powinien używać jawnego obsługiwacza submit.');
if (!html.includes('addEventListener("submit",createEvent)')) throw new Error('Formularz wydarzeń musi mieć jawnie podpięty submit.');

const serverPath = path.join(__dirname, '..', 'server.js');
const server = fs.readFileSync(serverPath, 'utf8');
if (server.includes('MAX(note) AS note')) throw new Error('Prywatny komentarz nie może trafiać do danych wydarzenia.');
if (!server.includes("ORDER BY CASE WHEN date >= date('now') THEN 0 ELSE 1 END, date ASC, time ASC")) throw new Error('Wydarzenia muszą być sortowane po terminie.');
if (!server.includes('reportOnly: true')) throw new Error('CSP powinna być włączona przynajmniej w trybie Report-Only.');

console.log(`OK: sprawdzono składnię ${scripts.length} skryptu/skryptów i podstawowe wymagania strony responsywnej.`);
