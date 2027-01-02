const mongoose = require('mongoose');

const tripRecordSchema = new mongoose.Schema(
  {
    // Date string in Indian timezone (YYYY-MM-DD) from Excel "Date" column
    tripDate: { type: String, required: true, index: true },
    tripDateObj: { type: Date, required: true, index: true },

    bus: { type: mongoose.Schema.Types.ObjectId, ref: 'Bus', required: true, index: true },
    vehicleNo: { type: String, required: true, trim: true, uppercase: true },
    vehicleKey: { type: String, required: true, index: true },
    vehicleType: { type: String, default: null, index: true },
    seatCapacity: { type: Number, default: null },

    route: { type: mongoose.Schema.Types.ObjectId, ref: 'Route', required: true, index: true },
    routeName: { type: String, required: true },
    routeCode: { type: String, default: null },
    // Always sourced from Route Master distanceKm
    tripKm: { type: Number, required: true, min: 0 },

    shift: { type: mongoose.Schema.Types.ObjectId, ref: 'Shift', required: true, index: true },
    shiftName: { type: String, required: true },

    inTime: { type: String, required: true }, // HH:mm
    inCount: { type: Number, required: true, min: 0 },
    outTime: { type: String, default: '' }, // HH:mm
    outCount: { type: Number, default: 0, min: 0 },

    tripRef: { type: String, default: '', trim: true, maxlength: 60 },
    // Unique key prevents accidental double-counting while allowing multiple distinct trips
    dedupKey: { type: String, required: true, unique: true },

    batchId: { type: mongoose.Schema.Types.ObjectId, ref: 'ImportBatch', default: null, index: true },
    source: { type: String, enum: ['EXCEL_IMPORT'], default: 'EXCEL_IMPORT' },
    uploadedBy: { type: mongoose.Schema.Types.ObjectId },
    uploadedByName: { type: String, default: '' },
  },
  { timestamps: true, collection: 'triprecords' }
);

tripRecordSchema.index({ tripDate: 1, shift: 1 });
tripRecordSchema.index({ tripDate: 1, vehicleKey: 1, shift: 1 });

tripRecordSchema.statics.buildDedupKey = ({ tripDate, vehicleKey, shiftId, routeId, tripRef, inTime, outTime }) => {
  const ref = String(tripRef || '').trim().toUpperCase().replace(/\s+/g, '');
  const tripId = ref || `${inTime || ''}-${outTime || ''}`;
  return `${tripDate}|${vehicleKey}|${shiftId}|${routeId}|${tripId}`;
};

module.exports = mongoose.model('TripRecord', tripRecordSchema);
