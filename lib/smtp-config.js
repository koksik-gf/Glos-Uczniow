'use strict';

function normalizeSmtpPassword(value) {
  return String(value || '').replace(/\s+/g, '');
}

module.exports = { normalizeSmtpPassword };
