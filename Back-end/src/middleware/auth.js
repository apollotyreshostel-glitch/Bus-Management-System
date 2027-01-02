const jwt = require('jsonwebtoken');
const env = require('../config/env');
const User = require('../models/User');
const SuperAdmin = require('../models/SuperAdmin');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const { getRolePermissions, userHasPermission } = require('../services/roleService');

const authenticate = asyncHandler(async (req, res, next) => {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) throw new ApiError(401, 'Authentication required');
  let payload;
  try {
    payload = jwt.verify(token, env.jwtSecret);
  } catch {
    throw new ApiError(401, 'Session expired or invalid. Please sign in again.');
  }

  let account = null;
  let authKind = 'user';

  if (payload.kind === 'superadmin') {
    account = await SuperAdmin.findById(payload.sub);
    authKind = 'superadmin';
  } else {
    account = await User.findById(payload.sub).populate('roleRef');
    authKind = 'user';
  }

  if (!account || !account.isActive || account.tokenVersion !== payload.tv) {
    throw new ApiError(401, 'Session expired or invalid. Please sign in again.');
  }

  // Load live permissions for this account
  const permissions = await getRolePermissions(account.role);

  const userObj = account.toJSON ? account.toJSON() : account.toObject();
  delete userObj.passwordHash;
  delete userObj.tokenVersion;
  userObj.permissions = permissions;

  req.user = userObj;
  req.authKind = authKind;
  next();
});

/**
 * Authorize middleware: checks if user has one of the specified roles OR possesses the specified permissions
 */
const authorize = (...rolesOrPermissions) => (req, res, next) => {
  if (!req.user) return next(new ApiError(401, 'Authentication required'));

  // Super Admin has complete access to everything
  if (req.user.role === 'SUPER_ADMIN') return next();

  const allowed = rolesOrPermissions.some((item) => {
    if (req.user.role === item) return true;
    if (userHasPermission(req.user, item)) return true;
    return false;
  });

  if (!allowed) {
    return next(new ApiError(403, 'You do not have permission to perform this action'));
  }

  next();
};

/**
 * Strict Super Admin guard: only authenticated accounts from the SuperAdmin collection
 */
const requireSuperAdmin = (req, res, next) => {
  if (!req.user) return next(new ApiError(401, 'Authentication required'));
  if (req.user.role !== 'SUPER_ADMIN' || req.authKind !== 'superadmin') {
    return next(new ApiError(403, 'Access denied. Super Admin authorization required.'));
  }
  next();
};

/**
 * Explicit permission guard middleware
 */
const requirePermission = (...permissionKeys) => (req, res, next) => {
  if (!req.user) return next(new ApiError(401, 'Authentication required'));
  if (req.user.role === 'SUPER_ADMIN') return next();

  const hasAny = permissionKeys.some((p) => userHasPermission(req.user, p));
  if (!hasAny) {
    return next(new ApiError(403, `Permission denied: ${permissionKeys.join(' or ')} required`));
  }
  next();
};

const signToken = (account, kind) => {
  const resolvedKind = kind || (account.role === 'SUPER_ADMIN' && account.superAdminId ? 'superadmin' : 'user');
  return jwt.sign(
    { sub: String(account._id), role: account.role, tv: account.tokenVersion, kind: resolvedKind },
    env.jwtSecret,
    { expiresIn: env.jwtExpires }
  );
};

module.exports = { authenticate, authorize, requireSuperAdmin, requirePermission, signToken, userHasPermission };
