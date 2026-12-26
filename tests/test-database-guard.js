const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);
const ALLOWED_TEST_DATABASES = new Set(['glos_test', 'glos_admin_bootstrap_test', 'glos_migration_test']);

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

  const forbiddenQueryKeys = new Set(['host', 'hostaddr', 'port', 'service', 'dbname']);
  for (const key of parsed.searchParams.keys()) {
    if (forbiddenQueryKeys.has(key.toLowerCase())) {
      throw new Error('Odmowa uruchomienia testów: adres bazy testowej nie może zawierać parametru nadpisującego cel połączenia.');
    }
  }

  const normalizedHost = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const databaseName = decodeURIComponent(parsed.pathname.startsWith('/') ? parsed.pathname.slice(1) : parsed.pathname);
  if (!['postgres:', 'postgresql:'].includes(parsed.protocol) ||
      !LOOPBACK_HOSTS.has(normalizedHost) ||
      !ALLOWED_TEST_DATABASES.has(databaseName)) {
    throw new Error('Odmowa uruchomienia testów: dozwolona jest wyłącznie jedna z jawnie dozwolonych, lokalnych baz testowych PostgreSQL.');
  }

  const configuredUrl = String(process.env.DATABASE_URL || '').trim();
  if (configuredUrl && configuredUrl !== raw) {
    throw new Error('Odmowa uruchomienia testów: DATABASE_URL różni się od jawnie wskazanej GLOS_TEST_DATABASE_URL.');
  }

  process.env.DATABASE_URL = raw;
  return raw;
}

module.exports = configureIsolatedTestDatabase;
