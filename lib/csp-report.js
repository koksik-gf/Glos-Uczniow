'use strict';

const MAX_REPORTS_PER_REQUEST = 5;
const DIRECTIVE_PATTERN = /^[a-z0-9-]{1,80}$/;

function asRecord(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
}

function normalizeCspReports(payload) {
  const entries = Array.isArray(payload)
    ? payload.slice(0, MAX_REPORTS_PER_REQUEST).map((entry) => {
      const record = asRecord(entry);
      if (record && typeof record.type === 'string' && record.type !== 'csp-violation') return null;
      return record ? (asRecord(record.body) || record) : null;
    })
    : [asRecord(payload)?.['csp-report'] || payload];

  const normalized = [];
  for (const entry of entries) {
    const report = asRecord(entry);
    if (!report) continue;

    const modernDirective = report.effectiveDirective ?? report['effective-directive'];
    const legacyDirective = report.violatedDirective ?? report['violated-directive'];
    const rawDirective = modernDirective ?? legacyDirective;
    const directiveText = typeof rawDirective === 'string' ? rawDirective.trim().toLowerCase() : '';
    const directive = modernDirective !== undefined
      ? directiveText
      : directiveText.split(' ', 1)[0];
    if (!DIRECTIVE_PATTERN.test(directive)) continue;

    const item = { directive };
    const disposition = String(report.disposition || '').trim().toLowerCase();
    if (disposition === 'report' || disposition === 'enforce') {
      item.disposition = disposition;
    }

    const rawStatus = report.statusCode ?? report['status-code'];
    const statusCode = Number(rawStatus);
    if (Number.isInteger(statusCode) && statusCode >= 100 && statusCode <= 599) {
      item.statusCode = statusCode;
    }

    // Intentionally omit document/blocked URLs, referrers, samples, policy text,
    // cookies, request headers and any other browser-provided fields.
    normalized.push(item);
  }

  return normalized;
}

module.exports = { normalizeCspReports };
