const express = require('express');
const bcrypt = require('bcryptjs');
const SuperAdmin = require('../models/SuperAdmin');
const User = require('../models/User');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const v = require('../utils/validate');
const { authenticate, requireSuperAdmin, signToken } = require('../middleware/auth');
const { logActivity } = require('../utils/activity');

const router = express.Router();
router.use(authenticate, requireSuperAdmin);

const snap = (s) => ({
  superAdminId: s.superAdminId,
  name: s.name,
  email: s.email,
  username: s.username,
  role: s.role,
  isActive: s.isActive,
  mustChangePassword: s.mustChangePassword,
});

// Logged-in Super Admin profile (dynamic from DB)
router.get(
  '/me',
  asyncHandler(async (req, res) => {
    const account = await SuperAdmin.findById(req.user._id);
    if (!account) throw new ApiError(404, 'Super Admin account not found');
    res.json({ superAdmin: account });
  })
);

// Update logged-in Super Admin profile
router.put(
  '/me',
  asyncHandler(async (req, res) => {
    const account = await SuperAdmin.findById(req.user._id);
    if (!account) throw new ApiError(404, 'Super Admin account not found');
    const before = snap(account);

    if (req.body.name !== undefined) account.name = v.str(req.body.name, 'Full name', { min: 2, max: 100 });
    if (req.body.email !== undefined) {
      const nextEmail = v.email(req.body.email, 'Email');
      const dup = await SuperAdmin.exists({ email: nextEmail, _id: { $ne: account._id } });
      if (dup) throw new ApiError(409, 'Email is already registered to another Super Admin');
      account.email = nextEmail;
    }

    await account.save();
    await logActivity(req, 'SUPERADMIN_PROFILE_UPDATE', {
      entity: 'SuperAdmin',
      entityId: account._id,
      previous: before,
      updated: snap(account),
    });
    res.json({ superAdmin: account });
  })
);

// Change logged-in Super Admin password
router.post(
  '/me/change-password',
  asyncHandler(async (req, res) => {
    const account = await SuperAdmin.findById(req.user._id).select('+passwordHash');
    if (!account) throw new ApiError(404, 'Super Admin account not found');

    const currentPassword = String(req.body.currentPassword || '');
    if (!(await bcrypt.compare(currentPassword, account.passwordHash))) {
      throw new ApiError(400, 'Current password is incorrect');
    }
    v.password(req.body.newPassword);
    if (currentPassword === req.body.newPassword) {
      throw new ApiError(400, 'New password must be different from current password');
    }

    account.passwordHash = await bcrypt.hash(req.body.newPassword, 12);
    account.mustChangePassword = false;
    account.tokenVersion += 1;
    await account.save();

    await logActivity(req, 'SUPERADMIN_PASSWORD_CHANGE', { entity: 'SuperAdmin', entityId: account._id });
    res.json({ token: signToken(account, 'superadmin'), message: 'Password updated successfully' });
  })
);

// List all Super Admins
router.get(
  '/',
  asyncHandler(async (req, res) => {
    const q = {};
    if (req.query.active === 'true') q.isActive = true;
    if (req.query.active === 'false') q.isActive = false;
    if (req.query.q) {
      const rx = new RegExp(v.escapeRegex(String(req.query.q).slice(0, 60)), 'i');
      q.$or = [{ superAdminId: rx }, { name: rx }, { username: rx }, { email: rx }];
    }
    const items = await SuperAdmin.find(q).sort({ createdAt: 1 });
    res.json({ items });
  })
);

// View single Super Admin details
router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const account = await SuperAdmin.findById(v.objectId(req.params.id, 'Super Admin id'));
    if (!account) throw new ApiError(404, 'Super Admin not found');
    res.json({ superAdmin: account });
  })
);

// Create a new Super Admin account
router.post(
  '/',
  asyncHandler(async (req, res) => {
    const name = v.str(req.body.name, 'Full name', { min: 2, max: 100 });
    const email = v.email(req.body.email, 'Email');
    const username = v.str(req.body.username, 'Username', { min: 3, max: 40 }).toLowerCase();
    if (!/^[a-z0-9._-]+$/.test(username)) {
      throw new ApiError(400, 'Username may contain letters, numbers, dot, dash and underscore only');
    }
    v.password(req.body.password);

    let superAdminId;
    if (req.body.superAdminId !== undefined && req.body.superAdminId !== '') {
      superAdminId = v.str(req.body.superAdminId, 'Super Admin ID', { min: 3, max: 32 }).toUpperCase();
      if (!/^[A-Z0-9_-]+$/.test(superAdminId)) {
        throw new ApiError(400, 'Super Admin ID may contain uppercase letters, numbers, dash and underscore only');
      }
      const idExists = await SuperAdmin.exists({ superAdminId });
      if (idExists) throw new ApiError(409, `Super Admin ID "${superAdminId}" already exists`);
    } else {
      superAdminId = await SuperAdmin.generateId();
    }

    const [emailDup, saUserDup, regularUserDup] = await Promise.all([
      SuperAdmin.exists({ email }),
      SuperAdmin.exists({ username }),
      User.exists({ username }),
    ]);
    if (emailDup) throw new ApiError(409, 'Email is already registered to another Super Admin');
    if (saUserDup || regularUserDup) throw new ApiError(409, 'Username is already taken');

    const account = await SuperAdmin.create({
      superAdminId,
      name,
      email,
      username,
      passwordHash: await bcrypt.hash(req.body.password, 12),
      role: 'SUPER_ADMIN',
      isActive: req.body.isActive === undefined ? true : v.bool(req.body.isActive),
      mustChangePassword: req.body.mustChangePassword === undefined ? false : v.bool(req.body.mustChangePassword),
    });

    await logActivity(req, 'SUPERADMIN_CREATE', {
      entity: 'SuperAdmin',
      entityId: account._id,
      updated: snap(account),
    });
    res.status(201).json({ superAdmin: account });
  })
);

// Update Super Admin profile / status
router.put(
  '/:id',
  asyncHandler(async (req, res) => {
    const account = await SuperAdmin.findById(v.objectId(req.params.id, 'Super Admin id'));
    if (!account) throw new ApiError(404, 'Super Admin not found');
    const before = snap(account);
    const isSelf = String(account._id) === String(req.user._id);

    if (req.body.name !== undefined) account.name = v.str(req.body.name, 'Full name', { min: 2, max: 100 });
    if (req.body.email !== undefined) {
      const nextEmail = v.email(req.body.email, 'Email');
      const dup = await SuperAdmin.exists({ email: nextEmail, _id: { $ne: account._id } });
      if (dup) throw new ApiError(409, 'Email is already registered to another Super Admin');
      account.email = nextEmail;
    }
    if (req.body.isActive !== undefined) {
      const nextActive = v.bool(req.body.isActive);
      if (isSelf && !nextActive) throw new ApiError(400, 'You cannot deactivate your own account');
      if (!nextActive && account.isActive) {
        const others = await SuperAdmin.countDocuments({ isActive: true, _id: { $ne: account._id } });
        if (!others) throw new ApiError(400, 'At least one active Super Admin is required');
      }
      if (nextActive !== account.isActive) account.tokenVersion += 1;
      account.isActive = nextActive;
    }

    await account.save();
    await logActivity(req, 'SUPERADMIN_UPDATE', {
      entity: 'SuperAdmin',
      entityId: account._id,
      previous: before,
      updated: snap(account),
    });
    res.json({ superAdmin: account });
  })
);

// Toggle Super Admin Active / Inactive status
router.patch(
  '/:id/status',
  asyncHandler(async (req, res) => {
    const account = await SuperAdmin.findById(v.objectId(req.params.id, 'Super Admin id'));
    if (!account) throw new ApiError(404, 'Super Admin not found');
    const isSelf = String(account._id) === String(req.user._id);
    const nextActive = req.body.isActive !== undefined ? v.bool(req.body.isActive) : !account.isActive;

    if (isSelf && !nextActive) throw new ApiError(400, 'You cannot deactivate your own account');
    if (!nextActive && account.isActive) {
      const others = await SuperAdmin.countDocuments({ isActive: true, _id: { $ne: account._id } });
      if (!others) throw new ApiError(400, 'At least one active Super Admin is required');
    }

    const before = snap(account);
    account.isActive = nextActive;
    account.tokenVersion += 1;
    await account.save();

    await logActivity(req, nextActive ? 'SUPERADMIN_ACTIVATE' : 'SUPERADMIN_DEACTIVATE', {
      entity: 'SuperAdmin',
      entityId: account._id,
      previous: before,
      updated: snap(account),
    });
    res.json({ superAdmin: account });
  })
);

// Reset / change a Super Admin's password
router.post(
  '/:id/change-password',
  asyncHandler(async (req, res) => {
    const account = await SuperAdmin.findById(v.objectId(req.params.id, 'Super Admin id')).select('+passwordHash');
    if (!account) throw new ApiError(404, 'Super Admin not found');
    v.password(req.body.newPassword);

    account.passwordHash = await bcrypt.hash(req.body.newPassword, 12);
    account.mustChangePassword = false;
    account.tokenVersion += 1;
    await account.save();

    await logActivity(req, 'SUPERADMIN_PASSWORD_RESET', {
      entity: 'SuperAdmin',
      entityId: account._id,
      meta: { superAdminId: account.superAdminId, username: account.username },
    });

    const isSelf = String(account._id) === String(req.user._id);
    res.json({
      message: isSelf
        ? 'Password updated successfully.'
        : 'Password reset. The Super Admin has been signed out of all devices.',
      ...(isSelf ? { token: signToken(account, 'superadmin') } : {}),
    });
  })
);

module.exports = router;
