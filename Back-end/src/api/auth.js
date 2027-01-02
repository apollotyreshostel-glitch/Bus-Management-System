const express = require('express');
const bcrypt = require('bcryptjs');
const rateLimit = require('express-rate-limit');
const User = require('../models/User');
const SuperAdmin = require('../models/SuperAdmin');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const v = require('../utils/validate');
const { authenticate, signToken } = require('../middleware/auth');
const { logActivity } = require('../utils/activity');
const { getRolePermissions } = require('../services/roleService');

const router = express.Router();
const DUMMY_HASH = bcrypt.hashSync('dummy-password-for-timing', 10);

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Too many login attempts. Please try again in 15 minutes.' },
});

router.post(
  '/login',
  loginLimiter,
  asyncHandler(async (req, res) => {
    const identifier = v.str(req.body.username || req.body.email, 'Username or email', { max: 120 }).toLowerCase();
    const pwd = typeof req.body.password === 'string' ? req.body.password : '';

    // Check dedicated SuperAdmin collection first (supports username or email)
    let account = await SuperAdmin.findOne({
      $or: [{ username: identifier }, { email: identifier }],
    }).select('+passwordHash');
    let authKind = 'superadmin';

    if (!account) {
      // Fall back to regular Users collection (Admin, Security, custom roles)
      account = await User.findOne({ username: identifier }).select('+passwordHash');
      authKind = 'user';
    }

    const ok = await bcrypt.compare(pwd, account ? account.passwordHash : DUMMY_HASH);
    if (!account || !ok) {
      await logActivity(req, 'LOGIN_FAILED', { meta: { username: identifier } });
      throw new ApiError(401, 'Invalid username or password');
    }
    if (!account.isActive) {
      await logActivity(req, 'LOGIN_BLOCKED', { actor: account, meta: { reason: 'inactive' } });
      throw new ApiError(403, 'This account has been deactivated. Contact the Super Admin.');
    }

    account.lastLoginAt = new Date();
    await account.save();

    const entity = authKind === 'superadmin' ? 'SuperAdmin' : 'User';
    await logActivity(req, 'LOGIN', { actor: account, entity, entityId: account._id });

    const permissions = await getRolePermissions(account.role);
    const userJson = account.toJSON();
    userJson.permissions = permissions;

    res.json({ token: signToken(account, authKind), user: userJson });
  })
);

router.get('/me', authenticate, (req, res) => res.json({ user: req.user }));

router.post(
  '/logout',
  authenticate,
  asyncHandler(async (req, res) => {
    const entity = req.authKind === 'superadmin' ? 'SuperAdmin' : 'User';
    await logActivity(req, 'LOGOUT', { entity, entityId: req.user._id });
    res.json({ message: 'Signed out' });
  })
);

router.post(
  '/change-password',
  authenticate,
  asyncHandler(async (req, res) => {
    const Model = req.authKind === 'superadmin' ? SuperAdmin : User;
    const entity = req.authKind === 'superadmin' ? 'SuperAdmin' : 'User';

    const account = await Model.findById(req.user._id).select('+passwordHash');
    if (!account) throw new ApiError(404, 'Account not found');

    if (!(await bcrypt.compare(String(req.body.currentPassword || ''), account.passwordHash))) {
      throw new ApiError(400, 'Current password is incorrect');
    }
    v.password(req.body.newPassword);
    if (String(req.body.currentPassword || '') === String(req.body.newPassword || '')) {
      throw new ApiError(400, 'New password must be different from current password');
    }

    account.passwordHash = await bcrypt.hash(req.body.newPassword, 12);
    account.tokenVersion += 1; // invalidates every other session
    if (req.authKind === 'superadmin') account.mustChangePassword = false;
    await account.save();

    await logActivity(req, 'PASSWORD_CHANGE', { entity, entityId: account._id });
    res.json({ token: signToken(account, req.authKind), message: 'Password changed' });
  })
);

module.exports = router;
