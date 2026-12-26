'use strict';

const APPROVED_TEST_DATABASE = 'glos_uczniow_pr7_staging_test';

function assertTestTarget(env = process.env) {
  const nodeEnv = String(env.NODE_ENV || '').toLowerCase();
  if (nodeEnv === 'production') {
    throw new Error('Odmowa: skrypt tworzenia ucznia testowego nie może działać w środowisku production.');
  }

  const rawUrl = String(env.DATABASE_URL || '').trim();
  if (!rawUrl) {
    return true; // Local SQLite development remains supported.
  }

  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Odmowa: DATABASE_URL ma nieprawidłowy format.');
  }

  if (!['postgres:', 'postgresql:'].includes(parsed.protocol)) {
    throw new Error('Odmowa: DATABASE_URL nie wskazuje na PostgreSQL.');
  }

  const forbiddenQueryKeys = new Set(['host', 'hostaddr', 'port', 'service', 'dbname']);
  for (const key of parsed.searchParams.keys()) {
    if (forbiddenQueryKeys.has(key.toLowerCase())) {
      throw new Error('Odmowa: DATABASE_URL nie może zawierać parametru nadpisującego cel połączenia.');
    }
  }

  let databaseName;
  try {
    databaseName = decodeURIComponent(parsed.pathname.slice(1));
  } catch {
    throw new Error('Odmowa: nazwa bazy w DATABASE_URL jest nieprawidłowa.');
  }

  if (databaseName !== APPROVED_TEST_DATABASE) {
    throw new Error('Odmowa: skrypt wymaga dokładnie zatwierdzonej, syntetycznej bazy PR #7.');
  }

  if (nodeEnv !== 'test') {
    throw new Error('Odmowa: połączenie PostgreSQL dla skryptu testowego wymaga NODE_ENV=test.');
  }

  const expectedHost = String(env.GLOS_TEST_DATABASE_HOST || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  const actualHost = String(parsed.hostname || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!expectedHost || expectedHost !== actualHost) {
    throw new Error('Odmowa: host PostgreSQL nie odpowiada jawnie skonfigurowanemu hostowi testowemu.');
  }

  if (!parsed.username || !parsed.password || !actualHost) {
    throw new Error('Odmowa: DATABASE_URL nie zawiera kompletnych danych połączenia PostgreSQL.');
  }

  return true;
}

module.exports = { assertTestTarget };
