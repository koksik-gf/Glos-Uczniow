'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { assertTestTarget } = require('../scripts/test-target-guard');

const approved = {
  NODE_ENV: 'test',
  DATABASE_URL: 'postgresql://test_user:test_pass@approved-test.internal:5432/glos_uczniow_pr7_staging_test',
  GLOS_TEST_DATABASE_HOST: 'approved-test.internal',
};

test('test student seeding allows local SQLite development', () => {
  assert.equal(assertTestTarget({ NODE_ENV: 'development' }), true);
});

test('test student seeding refuses production even if the approved test URL is supplied', () => {
  assert.throws(
    () => assertTestTarget({ ...approved, NODE_ENV: 'production' }),
    /nie może działać w środowisku production/
  );
});

test('test student seeding refuses the primary PostgreSQL database', () => {
  assert.throws(
    () => assertTestTarget({
      ...approved,
      DATABASE_URL: 'postgresql://user:pass@approved-test.internal:5432/glos_uczniow',
    }),
    /dokładnie zatwierdzonej/
  );
});

test('test student seeding accepts only the exact approved synthetic database and host', () => {
  assert.equal(assertTestTarget(approved), true);
});

test('test student seeding refuses a different host even when the database name matches', () => {
  assert.throws(
    () => assertTestTarget({
      ...approved,
      DATABASE_URL: 'postgresql://test_user:test_pass@other-host.internal:5432/glos_uczniow_pr7_staging_test',
    }),
    /host PostgreSQL nie odpowiada/
  );
});

test('test student seeding refuses a missing host allowlist', () => {
  const { GLOS_TEST_DATABASE_HOST, ...withoutHost } = approved;
  assert.throws(() => assertTestTarget(withoutHost), /host PostgreSQL nie odpowiada/);
});

test('test student seeding refuses PostgreSQL outside explicit test mode', () => {
  assert.throws(
    () => assertTestTarget({ ...approved, NODE_ENV: 'development' }),
    /wymaga NODE_ENV=test/
  );
});

test('test student seeding rejects malformed URLs and non-PostgreSQL schemes', () => {
  assert.throws(() => assertTestTarget({ DATABASE_URL: 'not-a-url' }), /nieprawidłowy format/);
  assert.throws(() => assertTestTarget({ DATABASE_URL: 'https://db.example.test/glos_test' }), /nie wskazuje na PostgreSQL/);
});

test('test student seeding rejects query parameters that override connection target', () => {
  for (const override of ['host=other.internal', 'HOST=other.internal', 'hostaddr=10.0.0.1', 'port=6543', 'service=prod', 'dbname=glos_uczniow']) {
    assert.throws(
      () => assertTestTarget({
        ...approved,
        DATABASE_URL: approved.DATABASE_URL + '?' + override,
      }),
      /parametru nadpisującego cel/
    );
  }
});

test('test student seeding normalizes IPv6 brackets when comparing hosts', () => {
  assert.equal(
    assertTestTarget({
      NODE_ENV: 'test',
      DATABASE_URL: 'postgresql://test_user:test_pass@[::1]:5432/glos_uczniow_pr7_staging_test',
      GLOS_TEST_DATABASE_HOST: '::1',
    }),
    true
  );
});
