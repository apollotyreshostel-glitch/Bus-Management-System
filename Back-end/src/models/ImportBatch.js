const mongoose = require('mongoose');

const issueSchema = new mongoose.Schema(
  {
    row: { type: Number, required: true },
    field: { type: String, required: true },
    value: { type: String, default: '' },
    issue: { type: String, required: true },
    type: { type: String, enum: ['ERROR', 'DUPLICATE', 'WARNING'], default: 'ERROR' },
  },
  { _id: false }
);

const importBatchSchema = new mongoose.Schema(
  {
    batchCode: { type: String, required: true, unique: true },
    fileName: { type: String, required: true },
    fileHash: { type: String, index: true },
    uploadType: { type: String, enum: ['TRIPS', 'VEHICLES'], default: 'TRIPS' },
    status: {
      type: String,
      enum: ['VALIDATED', 'IMPORTED', 'PARTIAL_IMPORT', 'FAILED'],
      default: 'VALIDATED',
      index: true,
    },
    totalRows: { type: Number, default: 0 },
    validCount: { type: Number, default: 0 },
    invalidCount: { type: Number, default: 0 },
    duplicateCount: { type: Number, default: 0 },
    importedCount: { type: Number, default: 0 },
    duplicateFileWarning: { type: Boolean, default: false },
    errors: { type: [issueSchema], default: [] },
    duplicates: { type: [issueSchema], default: [] },
    // Cleared right after confirmation so history docs remain compact
    stagedRows: { type: [mongoose.Schema.Types.Mixed], default: [], select: false },
    uploadedBy: { type: mongoose.Schema.Types.ObjectId },
    uploadedByName: { type: String, default: '' },
    uploadedByRole: { type: String, default: '' },
    importedAt: { type: Date, default: null },
  },
  { timestamps: true, collection: 'importbatches', suppressReservedKeysWarning: true }
);

importBatchSchema.set('toJSON', {
  transform: (doc, ret) => {
    delete ret.stagedRows;
    delete ret.__v;
    return ret;
  },
});

module.exports = mongoose.model('ImportBatch', importBatchSchema);
