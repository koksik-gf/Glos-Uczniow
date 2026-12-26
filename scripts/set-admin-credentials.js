require('dotenv').config();
const readline = require('node:readline/promises');
const bcrypt = require('bcryptjs');
const db = require('../db');
const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const ask = async (label) => (await rl.question(label)).trim();
const emailOk = (v) => {
  const s = String(v || '').trim();
  return s.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
};
(async () => {
  try {
    await db.init();
    const admins = await db.prepare("SELECT id,display_name,email FROM users WHERE role='admin' ORDER BY id").all();
    if (!admins.length) throw new Error('Nie ma konta administratora. Najpierw uruchom npm run setup-admin.');
    let admin = admins[0];
    if (admins.length > 1) {
      console.log('Dostępne konta administratora:');
      admins.forEach((a) => console.log(`ID ${a.id}: ${a.display_name} · ${a.email || 'brak e-maila'}`));
      const chosen = Number(await ask(`Podaj ID konta do zmiany [${admin.id}]: `)) || admin.id;
      admin = admins.find((a) => a.id === chosen);
      if (!admin) throw new Error('Nie znaleziono wybranego konta administratora.');
    }
    console.log(`Zmieniane konto: ${admin.display_name} (ID ${admin.id}).`);
    const email = (await ask(`Nowy e-mail logowania i odzyskiwania [${admin.email || 'brak'}]: `)).toLowerCase() || admin.email || '';
    if (!emailOk(email)) throw new Error('Podaj prawidłowy e-mail odzyskiwania (maks. 254 znaki).');
    const password = await ask('Nowe hasło administratora (12–128 znaków): ');
    if (password.length < 12 || password.length > 128) throw new Error('Hasło musi zawierać 12–128 znaków.');
    await db.transaction(async () => {
      const duplicate = await db.prepare("SELECT id FROM users WHERE role='admin' AND lower(email)=lower(?) AND id!=?").get(email, admin.id);
      if (duplicate) throw new Error('Ten adres e-mail jest już przypisany do innego konta administratora.');
      await db.prepare('UPDATE users SET email=?,pin_hash=?,failed_attempts=0,locked_until=NULL WHERE id=?').run(email,bcrypt.hashSync(password,12),admin.id);
      await db.prepare('DELETE FROM sessions WHERE user_id=?').run(admin.id);
      await db.prepare("DELETE FROM recovery_tokens WHERE user_id=? AND purpose='pin_reset'").run(admin.id);
      await db.prepare("UPDATE recovery_mail_queue SET status='failed',token_ciphertext=NULL,token_iv=NULL,token_tag=NULL,locked_until=NULL,last_error='admin_credentials_reset' WHERE user_id=? AND purpose='pin_reset' AND status IN ('queued','processing')").run(admin.id);
      await db.prepare("INSERT INTO audit_log(user_id,action,entity_type,entity_id,details_json) VALUES(?,'credentials_reset','admin_account',?,'{}')").run(admin.id,admin.id);
    }).immediate();
    console.log(`\nDane konta administratora zmieniono.\nLogowanie: adres e-mail + hasło.\nE-mail administratora: ${email}\nHasło zapisano w postaci bezpiecznego skrótu.\n\nStare sesje wylogowano. Zaloguj się nowymi danymi.`);
  } catch (err) {
    console.error(`Nie udało się zmienić danych administratora: ${err.message}`);
    process.exitCode = 1;
  } finally {
    rl.close();
    await db.close();
  }
})();
