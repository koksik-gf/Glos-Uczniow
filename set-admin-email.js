require('dotenv').config();
const readline = require('node:readline/promises');
const db = require('./db');
const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const emailOk = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v || '').trim());
(async () => {
  try {
    await db.init();
    const code = (await rl.question('Kod istniejącego administratora: ')).trim().toUpperCase().replace(/\s+/g, '');
    const admin = await db.prepare("SELECT id,display_name FROM users WHERE role='admin' AND login_code=? AND active=1").get(code);
    if (!admin) throw new Error('Nie znaleziono aktywnego konta administratora o takim kodzie.');
    const email = (await rl.question(`Nowy e-mail odzyskiwania dla ${admin.display_name}: `)).trim().toLowerCase();
    if (!emailOk(email) || email.length > 254) throw new Error('Podaj prawidłowy adres e-mail.');
    await db.prepare('UPDATE users SET email=? WHERE id=?').run(email, admin.id);
    console.log('Zapisano e-mail odzyskiwania. Pamiętaj, że trzeba też skonfigurować SMTP w ustawieniach hostingu.');
  } catch (e) { console.error(`Błąd aktualizacji e-maila: ${e.message}`); process.exitCode = 1; }
  finally { rl.close(); await db.close(); }
})();
