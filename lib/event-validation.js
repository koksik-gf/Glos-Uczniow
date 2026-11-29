'use strict';

const DATE_PATTERN = /^(\\d{4})-(\\d{2})-(\\d{2})$/;
const TIME_PATTERN = /^(?:[01]\\d|2[0-3]):[0-5]\\d$/;

/**
 * Validate the exact date/time formats used by the event editor.
 * Date parsing is performed in UTC and round-tripped to reject impossible dates
 * such as 2026-02-30 instead of allowing JavaScript to normalize them.
 */
function isValidEventDateTime(date, time) {
  if (typeof date !== 'string' || typeof time !== 'string') return false;

  const dateParts = DATE_PATTERN.exec(date);
  if (!dateParts || Number(dateParts[1]) < 2000) return false;

  const parsedDate = new Date(date + 'T00:00:00.000Z');
  return Number.isFinite(parsedDate.getTime()) &&
    parsedDate.toISOString().slice(0, 10) === date &&
    TIME_PATTERN.test(time);
}

module.exports = { isValidEventDateTime };
