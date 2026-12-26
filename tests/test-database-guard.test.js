const assert = require('node:assert/strict');
const { test } = require('node:test');
const configureIsolatedTestDatabase = require('./test-database-guard');

test('osłona testów odrzuca zewnętrzne, produkcyjne i niejawne bazy', () => {
  const previousTestUrl = process.env.GLOS_TEST_DATABASE_URL;
  const previousDatabaseUrl = process.env.DATABASE_URL;

  try {
    delete process.env.DATABASE_URL;
    process.env.GLOS_TEST_DATABASE_URL = 'postgresql://user:pass@db.render.com:5432/glos_test';
    assert.throws(configureIsolatedTestDatabase, /Odmowa uruchomienia testów/);

    process.env.GLOS_TEST_DATABASE_URL = 'postgresql://user:pass@127.0.0.1:5432/glos_production';
    assert.throws(configureIsolatedTestDatabase, /Odmowa uruchomienia testów/);

    process.env.GLOS_TEST_DATABASE_URL = 'postgresql://user:pass@127.0.0.1:5432/glos_test';
    process.env.DATABASE_URL = 'postgresql://user:pass@127.0.0.1:5432/glos_admin_bootstrap_test';
    assert.throws(configureIsolatedTestDatabase, /różni się od jawnie wskazanej/);

    delete process.env.DATABASE_URL;
    process.env.GLOS_TEST_DATABASE_URL = 'postgresql://user:pass@[::1]:5432/glos_test';
    assert.equal(configureIsolatedTestDatabase(), process.env.GLOS_TEST_DATABASE_URL);

    for (const override of ['host=other.internal', 'hostaddr=127.0.0.1', 'port=5433', 'service=prod', 'dbname=prod']) {
      delete process.env.DATABASE_URL;
      process.env.GLOS_TEST_DATABASE_URL = 'postgresql://user:pass@127.0.0.1:5432/glos_test?' + override;
      assert.throws(configureIsolatedTestDatabase, /parametru nadpisującego cel/);
    }

    delete process.env.DATABASE_URL;
    process.env.GLOS_TEST_DATABASE_URL = 'postgresql://user:pass@127.0.0.1:5432/glos_test';
    assert.equal(configureIsolatedTestDatabase(), process.env.GLOS_TEST_DATABASE_URL);
    assert.equal(process.env.DATABASE_URL, process.env.GLOS_TEST_DATABASE_URL);
  } finally {
    if (previousTestUrl === undefined) delete process.env.GLOS_TEST_DATABASE_URL;
    else process.env.GLOS_TEST_DATABASE_URL = previousTestUrl;
    if (previousDatabaseUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = previousDatabaseUrl;
  }
});
