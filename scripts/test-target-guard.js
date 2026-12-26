'use strict';

function assertTestTarget(env = process.env) {
  if (String(env.NODE_ENV || '').toLowerCase() === 'production') {
    throw new Error('Odmowa: skrypt tworzenia ucznia testowego nie może działać w środowisku production.');
  }

  const rawUrl = String(env.DATABASE_URL || '').trim();
  if (!rawUrl) return true; // Local SQLite development remains supported.

  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Odmowa: DATABASE_URL ma nieprawidłowy format.');
  }

  if (!['postgres:', 'postgresql:'].includes(parsed.protocol)) {
    throw new Error('Odmowa: DATABASE_URL nie wskazuje na PostgreSQL.');
  }

  let databaseName;
  try {
    databaseName = decodeURIComponent(parsed.pathname.replace(/^\\/+/, ''));
  } catch {
    throw new Error('Odmowa: nazwa bazy w DATABASE_URL jest nieprawidłowa.');
  }

  if (!/(^|[_-])test($|[_-])/i.test(databaseName)) {
    throw new Error('Odmowa: skrypt tworzenia ucznia testowego wymaga bazy PostgreSQL z osobnym członem „test” w nazwie.');
  }

  return true;
}

module.exports = { assertTestTarget };
