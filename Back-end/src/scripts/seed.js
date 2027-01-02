const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const env = require('../config/env');
const User = require('../models/User');
const SuperAdmin = require('../models/SuperAdmin');
const RouteModel = require('../models/Route');
const Shift = require('../models/Shift');
const Setting = require('../models/Setting');
const { ROLES } = require('../config/constants');
const v = require('../utils/validate');

const DEFAULT_ROUTES = [
  { name: 'Main Plant - North Campus', code: 'R-01', distanceKm: 18, isActive: true },
  { name: 'Main Plant - South City', code: 'R-02', distanceKm: 25, isActive: true },
  { name: 'Hostel Express - Sector 4', code: 'R-03', distanceKm: 12, isActive: true },
];

const DEFAULT_SHIFTS = [
  { name: 'Morning Shift (A)', startTime: '06:00', endTime: '14:00', isActive: true },
  { name: 'General Shift (G)', startTime: '09:00', endTime: '17:30', isActive: true },
  { name: 'Evening Shift (B)', startTime: '14:00', endTime: '22:00', isActive: true },
  { name: 'Night Shift (C)', startTime: '22:00', endTime: '06:00', isActive: true },
];

/**
 * Ensures at least one SuperAdmin record exists in the dedicated `superadmins` collection:
 * 1) If a SuperAdmin already exists, skip (no duplicates).
 * 2) Otherwise, migrate any legacy User doc with role=SUPER_ADMIN (preserving its existing bcrypt hash).
 * 3) Otherwise, create the initial SuperAdmin strictly from backend environment variables.
 * Never uses hardcoded passwords in source code.
 */
async function seedSuperAdmin() {
  console.log('--- Checking Super Admin Collection ---');
  const existingCount = await SuperAdmin.countDocuments();
  if (existingCount > 0) {
    console.log(`[SEED] SuperAdmin collection already has ${existingCount} account(s). Skipping.`);
    return;
  }

  // Migrate legacy SUPER_ADMIN accounts from the Users collection without resetting their password hash
  const legacyAdmins = await User.find({ role: ROLES.SUPER_ADMIN }).select('+passwordHash');
  if (legacyAdmins.length > 0) {
    for (const legacy of legacyAdmins) {
      const superAdminId = await SuperAdmin.generateId();
      const email =
        legacy.email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(legacy.email)
          ? legacy.email.toLowerCase()
          : env.superAdmin.email || `${legacy.username}@superadmin.local`;

      await SuperAdmin.create({
        superAdminId: env.superAdmin.id && legacyAdmins.length === 1 ? env.superAdmin.id : superAdminId,
        name: legacy.name || 'Super Admin',
        username: legacy.username.toLowerCase(),
        email,
        passwordHash: legacy.passwordHash,
        role: ROLES.SUPER_ADMIN,
        isActive: legacy.isActive,
        mustChangePassword: true,
        lastLoginAt: legacy.lastLoginAt,
      });
      console.log(`[MIGRATE] Migrated legacy Super Admin "${legacy.username}" into superadmins collection.`);
    }
    return;
  }

  // No SuperAdmin exists anywhere — initialize strictly from environment variables
  const { id, name, username, email, password } = env.superAdmin;
  if (!username || !email || !password) {
    console.warn(
      '[SEED] No Super Admin exists yet. Set SUPERADMIN_NAME, SUPERADMIN_USERNAME, SUPERADMIN_EMAIL, and SUPERADMIN_PASSWORD in environment variables to initialize the first Super Admin.'
    );
    return;
  }

  const validEmail = v.email(email, 'SUPERADMIN_EMAIL');
  const superAdminId = id || (await SuperAdmin.generateId());
  const hash = await bcrypt.hash(password, 12);

  await SuperAdmin.create({
    superAdminId,
    name: name || 'Super Admin',
    username: username.toLowerCase(),
    email: validEmail,
    passwordHash: hash,
    role: ROLES.SUPER_ADMIN,
    isActive: true,
    mustChangePassword: true,
  });
  console.log(`[SEED] Initialized first Super Admin "${username}" (${superAdminId}) from environment variables.`);
}

async function seedUsers() {
  console.log('--- Checking Optional Non-SuperAdmin Seed Accounts ---');
  const optionalAccounts = [
    {
      name: 'Admin',
      username: 'admin',
      password: process.env.ADMIN_PASSWORD,
      role: ROLES.ADMIN,
    },
    {
      name: 'Security Officer',
      username: 'security',
      password: process.env.SECURITY_PASSWORD,
      role: ROLES.SECURITY,
    },
  ];

  for (const acc of optionalAccounts) {
    const existing = await User.findOne({ username: acc.username.toLowerCase() });
    if (existing) {
      console.log(`[SEED] Account exists: ${acc.username} (Role: ${existing.role})`);
      continue;
    }
    if (!acc.password) {
      console.log(`[SEED] Skipped creating "${acc.username}" (env password not configured).`);
      continue;
    }
    const hash = await bcrypt.hash(acc.password, 12);
    await User.create({
      name: acc.name,
      username: acc.username.toLowerCase(),
      role: acc.role,
      passwordHash: hash,
      isActive: true,
    });
    console.log(`[SEED] Created account: ${acc.username} (Role: ${acc.role})`);
  }
}

async function seedMasterData() {
  await Setting.get();

  const routeCount = await RouteModel.countDocuments();
  if (routeCount === 0) {
    await RouteModel.insertMany(DEFAULT_ROUTES);
    console.log(`[SEED] Seeded ${DEFAULT_ROUTES.length} initial routes.`);
  }

  const shiftCount = await Shift.countDocuments();
  if (shiftCount === 0) {
    await Shift.insertMany(DEFAULT_SHIFTS);
    console.log(`[SEED] Seeded ${DEFAULT_SHIFTS.length} initial shifts.`);
  }
}

async function runSeed() {
  try {
    mongoose.set('strictQuery', true);
    await mongoose.connect(env.mongoUri);
    console.log('Connected to MongoDB for seeding/migration');

    await SuperAdmin.syncIndexes();
    await seedMasterData();
    await seedSuperAdmin();
    await seedUsers();

    console.log('Database seeding/migration completed successfully.');
  } catch (err) {
    console.error('Seeding error:', err);
    throw err;
  }
}

module.exports = { seedSuperAdmin, seedUsers, seedMasterData, runSeed };

if (require.main === module) {
  runSeed()
    .then(() => process.exit(0))
    .catch(() => process.exit(1));
}
