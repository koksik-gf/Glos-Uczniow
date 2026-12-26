'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { isValidEventDateTime } = require('../lib/event-validation');

test('accepts valid ISO calendar dates and 24-hour times', () => {
  const valid = [
    ['2026-11-29', '20:30'],
    ['2024-02-29', '00:00'],
    ['2000-02-29', '23:59'],
    ['2100-03-01', '09:05'],
    ['9999-12-31', '12:00'],
  ];

  for (const [date, time] of valid) {
    assert.equal(isValidEventDateTime(date, time), true, date + ' ' + time);
  }
});

test('rejects impossible dates and unsupported date formats', () => {
  const invalid = [
    ['2025-02-29', '12:00'],
    ['2026-04-31', '12:00'],
    ['2100-02-29', '12:00'],
    ['2026-13-01', '12:00'],
    ['2026-00-10', '12:00'],
    ['2026-11-00', '12:00'],
    ['1999-12-31', '12:00'],
    ['2026/11/29', '12:00'],
    ['2026-11-29T12:00', '12:00'],
    ['', '12:00'],
    [null, '12:00'],
  ];

  for (const [date, time] of invalid) {
    assert.equal(isValidEventDateTime(date, time), false, String(date) + ' ' + time);
  }
});

test('rejects invalid clock values and non-HH:MM time formats', () => {
  const invalidTimes = ['24:00', '23:60', '12:99', '9:05', '12.30', '', null, ' 12:30 '];

  for (const time of invalidTimes) {
    assert.equal(isValidEventDateTime('2026-11-29', time), false, String(time));
  }
});
