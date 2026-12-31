const mongoose = require('mongoose');

const SETTING_DEFAULTS = {
  key: 'app',
  appName: 'TRANSPORT MANAGEMENT SYSTEM',
  primaryColor: '#7c3aed',
  secondaryColor: '#f5f3ff',
  logoFile: null,
  timezone: 'Asia/Kolkata',
  duplicateScanWindowSeconds: 30,
  securityCanCorrect: true,
  maxHeadcount: 200,
  headcountBasis: 'ALL',
};

const settingSchema = new mongoose.Schema(
  {
    key: { type: String, default: SETTING_DEFAULTS.key, unique: true },
    appName: { type: String, default: SETTING_DEFAULTS.appName, maxlength: 60 },
    primaryColor: { type: String, default: SETTING_DEFAULTS.primaryColor },
    secondaryColor: { type: String, default: SETTING_DEFAULTS.secondaryColor },
    logoFile: { type: String, default: SETTING_DEFAULTS.logoFile },
    timezone: { type: String, default: SETTING_DEFAULTS.timezone },
    duplicateScanWindowSeconds: { type: Number, default: SETTING_DEFAULTS.duplicateScanWindowSeconds, min: 0, max: 3600 },
    securityCanCorrect: { type: Boolean, default: SETTING_DEFAULTS.securityCanCorrect },
    maxHeadcount: { type: Number, default: SETTING_DEFAULTS.maxHeadcount, min: 1, max: 1000 },
    // which transactions are summed for "headcount": ALL | IN | OUT
    headcountBasis: { type: String, enum: ['ALL', 'IN', 'OUT'], default: SETTING_DEFAULTS.headcountBasis },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true }
);

settingSchema.statics.get = async function () {
  try {
    const doc = await this.findOneAndUpdate(
      { key: 'app' },
      { $setOnInsert: { ...SETTING_DEFAULTS } },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
    if (doc) return doc;
  } catch (err) {
    // Handle simultaneous first-time upsert race condition on unique key "app"
    if (err && err.code === 11000) {
      const existing = await this.findOne({ key: 'app' });
      if (existing) return existing;
    }
    throw err;
  }
  const existing = await this.findOne({ key: 'app' });
  if (existing) return existing;
  throw new Error('Failed to load or initialize application settings document.');
};

const Setting = mongoose.model('Setting', settingSchema);
Setting.DEFAULTS = SETTING_DEFAULTS;
module.exports = Setting;
