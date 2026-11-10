require('dotenv').config();
const readline = require('node:readline/promises');
const crypto = require('node:crypto');
const bcrypt = require('bcryptjs');
const db = require('../db');
const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const ask = async (label) => (await rl.question(label)).trim();
const emailOk = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v || '').trim());
const generatedCode = () => `ADM-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
(async () => {
  try {
    await db.init();
    const admins = await db.prepare("SELECT id,display_name,email,login_code FROM users WHERE role='admin' ORDER BY id").all();
    if (!admins.length) throw new Error('Nie ma konta administratora. Najpierw uruchom npm run setup-admin.');
    let admin = admins[0];
    if (admins.length > 1) {
      console.log('Dostępne konta administratora:');
      admins.forEach((a) => console.log(`ID ${a.id}: ${a.display_name} · ${a.login_code}`));
      const chosen = Number(await ask(`Podaj ID konta do zmiany [${admin.id}]: `)) || admin.id;
      admin = admins.find((a) => a.id === chosen);
      if (!admin) throw new Error('Nie znaleziono wybranego konta administratora.');
    }
    console.log(`Zmieniane konto: ${admin.display_name} (ID ${admin.id}).`);
    let code = (await ask('Nowy kod logowania (Enter = wygeneruj bezpieczny): ')).toUpperCase().replace(/\s+/g, '');
    if (!code) code = generatedCode();
    if (code.length < 6 || code.length > 48 || !/^[A-Z0-9-]+$/.test(code)) throw new Error('Kod musi mieć 6–48 znaków: litery A–Z, cyfry i myślniki.');
    if (await db.prepare('SELECT 1 FROM users WHERE login_code=? AND id!=?').get(code, admin.id)) throw new Error('Ten kod jest już przypisany do innego konta.');
    const emailInput = (await ask(`E-mail odzyskiwania [pozostaw puste, aby zachować ${admin.email || 'brak'}]: `)).toLowerCase();
    const email = emailInput || admin.email || '';
    if (!emailOk(email)) throw new Error('Podaj prawidłowy e-mail odzyskiwania.');
    const pin = await ask('Nowy PIN administratora (6–12 cyfr): ');
    if (!/^\d{6,12}$/.test(pin)) throw new Error('PIN musi zawierać 6–12 cyfr.');
    await db.transaction(async () => {
      await db.prepare('UPDATE users SET login_code=?,email=?,pin_hash=?,failed_attempts=0,locked_until=NULL WHERE id=?').run(code,email,bcrypt.hashSync(pin,12),admin.id);
      await db.prepare('DELETE FROM sessions WHERE user_id=?').run(admin.id);
      await db.prepare("INSERT INTO audit_log(user_id,action,entity_type,entity_id,details_json) VALUES(?,'credentials_reset','admin_account',?,'{}')").run(admin.id,admin.id);
    }).immediate();
    console.log(`\nDane konta administratora zmieniono.\nKod logowania: ${code}\nPIN: zapisany w postaci bezpiecznego skrótu (nie można odczytać go z bazy).\nE-mail odzyskiwania: ${email}\n\nStare sesje wylogowano. Zaloguj się nowymi danymi.`);
  } catch (err) {
    console.error(`Nie udało się zmienić danych administratora: ${err.message}`);
    process.exitCode = 1;
  } finally {
    rl.close();
    await db.close();
  }
})();
