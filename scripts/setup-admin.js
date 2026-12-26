require('dotenv').config();
const readline = require('node:readline/promises');
const crypto = require('node:crypto');
const bcrypt = require('bcryptjs');
const db = require('../db');
const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const emailOk = (v) => {
  const s = String(v || '').trim();
  return s.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
};
const ask = async (label) => (await rl.question(label)).trim();
const generatedAdminCode = () => `ADM-${crypto.randomBytes(12).toString('hex').toUpperCase()}`;
(async () => {
  try {
    await db.init();
    const existing = await db.prepare("SELECT id,login_code FROM users WHERE role='admin' ORDER BY id").all();
    if (existing.length) {
      console.log('Konto administratora już istnieje. Nie zmieniono żadnych danych.');
      console.log('Aby zmienić e-mail odzyskiwania istniejącego administratora, uruchom: npm run set-admin-email');
      return;
    }
    const name = (await ask('Nazwa administratora [Administrator SLO7]: ')) || 'Administrator SLO7';
    const code = generatedAdminCode();
    const email = (await ask('E-mail administratora do odzyskiwania dostępu: ')).toLowerCase();
    if (!emailOk(email)) throw new Error('Podaj prawidłowy adres e-mail.');
    const password = await ask('Hasło administratora (12–128 znaków): ');
    if (password.length < 12 || password.length > 128) throw new Error('Hasło musi zawierać 12–128 znaków.');
    const info = await db.prepare("INSERT INTO users(display_name,role,class_name,email,login_code,pin_hash) VALUES(?,'admin',NULL,?,?,?)").run(name,email,code,bcrypt.hashSync(password,12));
    console.log(`\nKonto administratora utworzone (ID ${info.lastInsertRowid}).\nLogowanie: adres e-mail + hasło.\nE-mail administratora: ${email}\nHasło zapisano jako bezpieczny hash.`);
  } catch (e) { console.error(`Błąd konfiguracji: ${e.message}`); process.exitCode = 1; }
  finally { rl.close(); await db.close(); }
})();
