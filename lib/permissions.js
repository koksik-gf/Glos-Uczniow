'use strict';

const ROLE_PERMISSIONS = Object.freeze({
  admin: Object.freeze(['*']),
  council: Object.freeze([
    'student:participate',
    'events:manage',
    'surveys:manage',
    'feedback:manage',
    'ideas:manage',
    'impact:manage',
  ]),
  student: Object.freeze(['student:participate']),
});

function hasPermission(role, permission) {
  const permissions = ROLE_PERMISSIONS[String(role || '')];
  return Array.isArray(permissions) &&
    (permissions.includes('*') || permissions.includes(String(permission || '')));
}

function permissionsForRole(role) {
  const permissions = ROLE_PERMISSIONS[String(role || '')] || [];
  return permissions.includes('*') ? ['*'] : [...permissions];
}

module.exports = {
  ROLE_PERMISSIONS,
  hasPermission,
  permissionsForRole,
};
