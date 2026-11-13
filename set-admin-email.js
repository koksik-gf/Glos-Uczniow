require('dotenv').config();
const readline = require('node:readline/promises');
const db = require('./db');
const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const emailOk = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v || '').trim());
(async () => {
  try {
    await db.init();
    const currentEmail = (await rl.question('Obecny e-mail administratora: ')).trim().toLowerCase();
    const admin = await db.prepare("SELECT id,display_name FROM users WHERE role='admin' AND lower(email)=? AND active=1").get(currentEmail);
    if (!admin) throw new Error('Nie znaleziono aktywnego konta administratora o takim adresie e-mail.');
    const email = (await rl.question(`Nowy e-mail odzyskiwania dla ${admin.display_name}: `)).trim().toLowerCase();
    if (!emailOk(email) || email.length > 254) throw new Error('Podaj prawidłowy adres e-mail.');
    await db.prepare('UPDATE users SET email=? WHERE id=?').run(email, admin.id);
    console.log('Zapisano nowy e-mail logowania i odzyskiwania administratora. Pamiętaj, że trzeba też skonfigurować SMTP w ustawieniach hostingu.');
  } catch (e) { console.error(`Błąd aktualizacji e-maila: ${e.message}`); process.exitCode = 1; }
  finally { rl.close(); await db.close(); }
})();
