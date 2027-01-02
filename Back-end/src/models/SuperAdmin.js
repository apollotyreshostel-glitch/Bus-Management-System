const mongoose = require('mongoose');

const superAdminSchema = new mongoose.Schema(
  {
    superAdminId: {
      type: String,
      required: true,
      unique: true,
      uppercase: true,
      trim: true,
      minlength: 3,
      maxlength: 32,
    },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 120 },
    username: { type: String, required: true, unique: true, lowercase: true, trim: true, minlength: 3, maxlength: 40 },
    passwordHash: { type: String, required: true, select: false },
    role: { type: String, default: 'SUPER_ADMIN', enum: ['SUPER_ADMIN'], immutable: true },
    isActive: { type: Boolean, default: true, index: true },
    mustChangePassword: { type: Boolean, default: false },
    tokenVersion: { type: Number, default: 0 },
    lastLoginAt: Date,
  },
  { timestamps: true, collection: 'superadmins' }
);

superAdminSchema.set('toJSON', {
  transform: (doc, ret) => {
    delete ret.passwordHash;
    delete ret.tokenVersion;
    delete ret.__v;
    return ret;
  },
});

superAdminSchema.statics.generateId = async function () {
  const existing = await this.find({ superAdminId: /^SA-\d+$/ }).select('superAdminId').lean();
  let max = 0;
  for (const row of existing) {
    const n = Number(String(row.superAdminId).slice(3));
    if (Number.isInteger(n) && n > max) max = n;
  }
  return `SA-${String(max + 1).padStart(4, '0')}`;
};

module.exports = mongoose.model('SuperAdmin', superAdminSchema);
