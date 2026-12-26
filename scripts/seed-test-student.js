require('dotenv').config();
const readline = require('node:readline/promises');
const crypto = require('node:crypto');
const bcrypt = require('bcryptjs');
const db = require('../db');
const { assertTestTarget } = require('./test-target-guard');
const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const randomChar = () => alphabet[crypto.randomInt(0, alphabet.length)];
const emailOk = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v || '').trim());
const makeCode = () => { const raw = Array.from({length:12}, randomChar).join(''); return `TEST-${raw.slice(0,4)}-${raw.slice(4,8)}-${raw.slice(8)}`; };
(async () => {
  try {
    // Refuse the primary database before db.init() can create or alter any schema.
    assertTestTarget();
    await db.init();
    let code = (await rl.question('Kod rejestracyjny ucznia testowego (Enter = wygeneruj bezpieczny kod): ')).trim().toUpperCase().replace(/\s+/g, '');
    if (!code) code = makeCode();
    if (!/^[A-Z0-9-]{8,48}$/.test(code)) throw new Error('Kod musi mieć 8–48 znaków: litery A–Z, cyfry i myślniki.');
    const emailInput = (await rl.question('E-mail ucznia testowego (Enter = ustawi sam podczas rejestracji): ')).trim().toLowerCase();
    if (emailInput && !emailOk(emailInput)) throw new Error('Podaj prawidłowy adres e-mail albo pozostaw puste pole.');
    const email = emailInput || null;
    const existing = await db.prepare("SELECT id,login_code,registration_completed_at FROM users WHERE role='student' AND lower(display_name)=lower(?) AND upper(class_name)=?").get('Uczeń Testowy','3B');
    if (existing) {
      if (existing.registration_completed_at) {
        console.log(`Konto Uczeń Testowy · 3B jest już zarejestrowane. Nie zmieniono kodu ani danych. Obecny kod logowania: ${existing.login_code}`);
        return;
      }
      const occupied = await db.prepare('SELECT id FROM users WHERE login_code=? AND id!=?').get(code, existing.id);
      if (occupied) throw new Error('Podany kod jest już przypisany do innego konta. Uruchom skrypt ponownie.');
      await db.prepare('UPDATE users SET login_code=?,email=?,pin_hash=?,failed_attempts=0,locked_until=NULL WHERE id=?').run(code,email,bcrypt.hashSync(crypto.randomBytes(24).toString('hex'),12),existing.id);
      console.log(`Zaktualizowano nieaktywowane konto testowe: Uczeń Testowy · 3B\nKod rejestracji: ${code}\nE-mail: ${email || 'uczeń poda własny podczas rejestracji'}\n\nUczeń testowy powinien wejść w „Zarejestruj się”, użyć tego kodu, wybrać własny PIN i podać swój e-mail.`);
      return;
    }
    if (await db.prepare('SELECT 1 FROM users WHERE login_code=?').get(code)) throw new Error('Podany kod jest już przypisany do innego konta. Uruchom skrypt ponownie.');
    const placeholderHash = bcrypt.hashSync(crypto.randomBytes(24).toString('hex'),12);
    const result = await db.prepare("INSERT INTO users(display_name,role,class_name,email,login_code,pin_hash) VALUES(?,'student',?,?,?,?)").run('Uczeń Testowy','3B',email,code,placeholderHash);
    const admin = await db.prepare("SELECT id FROM users WHERE role='admin' LIMIT 1").get();
    if (admin) await db.prepare('INSERT INTO audit_log(user_id,action,entity_type,entity_id,details_json) VALUES(?,?,?,?,?)').run(admin.id,'created','test_student_account',result.lastInsertRowid,JSON.stringify({className:'3B'}));
    console.log(`\nUtworzono konto gotowe do pierwszej rejestracji: Uczeń Testowy · 3B\nKod rejestracji ucznia: ${code}\nE-mail: ${email || 'uczeń poda własny podczas rejestracji'}\n\nNie ma PIN-u startowego: uczeń testowy ustawi własny PIN na stronie „Zarejestruj się”. Przekaż kod prywatnie.`);
  } catch (e) { console.error(`Błąd tworzenia konta testowego: ${e.message}`); process.exitCode = 1; }
  finally { rl.close(); await db.close(); }
})();
