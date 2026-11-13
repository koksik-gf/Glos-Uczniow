require('dotenv').config();
const readline = require('node:readline/promises');
const crypto = require('node:crypto');
const bcrypt = require('bcryptjs');
const db = require('../db');
const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const emailOk = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v || '').trim());
const ask = async (label) => (await rl.question(label)).trim();
const generatedAdminCode = () => `ADM-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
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
    let code = (await ask('Kod logowania administratora (Enter = wygeneruj bezpieczny kod): ')).toUpperCase().replace(/\s+/g, '');
    if (!code) code = generatedAdminCode();
    if (code.length < 6 || code.length > 48 || !/^[A-Z0-9-]+$/.test(code)) throw new Error('Kod musi mieć 6–48 znaków: litery A–Z, cyfry i myślniki.');
    if (await db.prepare('SELECT 1 FROM users WHERE login_code=?').get(code)) throw new Error('Ten kod logowania jest już zajęty. Uruchom konfigurator ponownie.');
    const email = (await ask('E-mail administratora do odzyskiwania dostępu: ')).toLowerCase();
    if (!emailOk(email)) throw new Error('Podaj prawidłowy adres e-mail.');
    const pin = await ask('Nowy PIN administratora (4–12 cyfr): ');
    if (!/^\d{4,12}$/.test(pin)) throw new Error('PIN musi zawierać 4–12 cyfr.');
    const info = await db.prepare("INSERT INTO users(display_name,role,class_name,email,login_code,pin_hash) VALUES(?,'admin',NULL,?,?,?)").run(name,email,code,bcrypt.hashSync(pin,12));
    console.log(`\nKonto administratora utworzone (ID ${info.lastInsertRowid}).\nKod logowania: ${code}\nPIN: ${pin}\nE-mail odzyskiwania: ${email}\n\nZapisz kod i PIN w bezpiecznym miejscu. PIN nie jest przechowywany w postaci jawnej.`);
  } catch (e) { console.error(`Błąd konfiguracji: ${e.message}`); process.exitCode = 1; }
  finally { rl.close(); await db.close(); }
})();
