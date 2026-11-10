const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);

function configureIsolatedTestDatabase() {
  const raw = String(process.env.GLOS_TEST_DATABASE_URL || '').trim();
  if (!raw) {
    throw new Error('Brak GLOS_TEST_DATABASE_URL. Testy PostgreSQL wymagają osobnego adresu bazy testowej.');
  }

  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error('GLOS_TEST_DATABASE_URL ma nieprawidłowy format.');
  }

  const databaseName = decodeURIComponent(parsed.pathname.startsWith('/') ? parsed.pathname.slice(1) : parsed.pathname);
  if (!['postgres:', 'postgresql:'].includes(parsed.protocol) ||
      !LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase()) ||
      !/_test$/i.test(databaseName)) {
    throw new Error('Odmowa uruchomienia testów: dozwolona jest wyłącznie lokalna baza PostgreSQL o nazwie kończącej się na _test.');
  }

  const configuredUrl = String(process.env.DATABASE_URL || '').trim();
  if (configuredUrl && configuredUrl !== raw) {
    throw new Error('Odmowa uruchomienia testów: DATABASE_URL różni się od jawnie wskazanej GLOS_TEST_DATABASE_URL.');
  }

  process.env.DATABASE_URL = raw;
  return raw;
}

module.exports = configureIsolatedTestDatabase;
