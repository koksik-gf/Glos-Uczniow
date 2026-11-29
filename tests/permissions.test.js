'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { hasPermission, permissionsForRole } = require('../lib/permissions');

test('administrator retains full permission set', () => {
  assert.equal(hasPermission('admin', 'accounts:manage'), true);
  assert.equal(hasPermission('admin', 'content:archive'), true);
  assert.deepEqual(permissionsForRole('admin'), ['*']);
});

test('council can manage approved school content, but not accounts or infrastructure', () => {
  for (const permission of [
    'student:participate',
    'events:manage',
    'surveys:manage',
    'feedback:manage',
    'ideas:manage',
    'impact:manage',
  ]) {
    assert.equal(hasPermission('council', permission), true, permission);
  }

  for (const permission of [
    'accounts:manage',
    'content:archive',
    'admin:settings',
    'secrets:manage',
    'infrastructure:manage',
    'mfa:manage',
  ]) {
    assert.equal(hasPermission('council', permission), false, permission);
  }
});

test('student can participate but cannot manage content or accounts', () => {
  assert.equal(hasPermission('student', 'student:participate'), true);
  assert.equal(hasPermission('student', 'events:manage'), false);
  assert.equal(hasPermission('student', 'surveys:manage'), false);
  assert.equal(hasPermission('student', 'accounts:manage'), false);
});

test('unknown and missing roles fail closed', () => {
  assert.equal(hasPermission('unknown', 'student:participate'), false);
  assert.equal(hasPermission(null, 'student:participate'), false);
  assert.deepEqual(permissionsForRole('unknown'), []);
});
