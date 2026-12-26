'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { assertTestTarget } = require('../scripts/test-target-guard');

test('test student seeding allows local SQLite development', () => {
  assert.equal(assertTestTarget({ NODE_ENV: 'development' }), true);
});

test('test student seeding refuses production even if a test database URL is supplied', () => {
  assert.throws(
    () => assertTestTarget({
      NODE_ENV: 'production',
      DATABASE_URL: 'postgresql://user:pass@db.example.test:5432/glos_test',
    }),
    /nie może działać w środowisku production/
  );
});

test('test student seeding refuses the primary PostgreSQL database', () => {
  assert.throws(
    () => assertTestTarget({
      NODE_ENV: 'development',
      DATABASE_URL: 'postgresql://user:pass@db.example.test:5432/glos_uczniow',
    }),
    /wymaga bazy PostgreSQL/
  );
});

test('test student seeding accepts a separately named synthetic test database', () => {
  assert.equal(assertTestTarget({
    NODE_ENV: 'development',
    DATABASE_URL: 'postgresql://user:pass@db.example.test:5432/glos_uczniow_pr7_staging_test',
  }), true);
});

test('test student seeding rejects malformed URLs and non-PostgreSQL schemes', () => {
  assert.throws(() => assertTestTarget({ DATABASE_URL: 'not-a-url' }), /nieprawidłowy format/);
  assert.throws(() => assertTestTarget({ DATABASE_URL: 'https://db.example.test/glos_test' }), /nie wskazuje na PostgreSQL/);
});
