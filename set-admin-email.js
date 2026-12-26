require('dotenv').config();
const readline = require('node:readline/promises');
const db = require('./db');
const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const emailOk = (v) => {
  const s = String(v || '').trim();
  return s.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
};
(async () => {
  try {
    await db.init();
    const currentEmail = (await rl.question('Obecny e-mail administratora: ')).trim().toLowerCase();
    const admin = await db.prepare("SELECT id,display_name FROM users WHERE role='admin' AND lower(email)=? AND active=1").get(currentEmail);
    if (!admin) throw new Error('Nie znaleziono aktywnego konta administratora o takim adresie e-mail.');
    const email = (await rl.question(`Nowy e-mail odzyskiwania dla ${admin.display_name}: `)).trim().toLowerCase();
    if (!emailOk(email)) throw new Error('Podaj prawidłowy adres e-mail (maks. 254 znaki).');
    await db.transaction(async () => {
      const duplicate = await db.prepare("SELECT id FROM users WHERE role='admin' AND lower(email)=lower(?) AND id!=?").get(email, admin.id);
      if (duplicate) throw new Error('Ten adres e-mail jest już przypisany do innego konta administratora.');
      await db.prepare('UPDATE users SET email=? WHERE id=?').run(email, admin.id);
      await db.prepare("DELETE FROM recovery_tokens WHERE user_id=? AND purpose='pin_reset'").run(admin.id);
      await db.prepare("UPDATE recovery_mail_queue SET status='failed',token_ciphertext=NULL,token_iv=NULL,token_tag=NULL,locked_until=NULL,last_error='recovery_email_changed' WHERE user_id=? AND purpose='pin_reset' AND status IN ('queued','processing')").run(admin.id);
    }).immediate();
    console.log('Zapisano nowy e-mail logowania i odzyskiwania administratora. Pamiętaj, że trzeba też skonfigurować SMTP w ustawieniach hostingu.');
  } catch (e) { console.error(`Błąd aktualizacji e-maila: ${e.message}`); process.exitCode = 1; }
  finally { rl.close(); await db.close(); }
})();
