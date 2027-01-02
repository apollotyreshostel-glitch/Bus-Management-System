const express = require('express');
const crypto = require('crypto');
const multer = require('multer');
const mongoose = require('mongoose');
const ExcelJS = require('exceljs');
const { DateTime } = require('luxon');
const Bus = require('../models/Bus');
const RouteModel = require('../models/Route');
const Shift = require('../models/Shift');
const Setting = require('../models/Setting');
const TripRecord = require('../models/TripRecord');
const ImportBatch = require('../models/ImportBatch');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const v = require('../utils/validate');
const { ROLES } = require('../config/constants');
const { authenticate, authorize } = require('../middleware/auth');
const { logActivity } = require('../utils/activity');

const router = express.Router();
router.use(authenticate, authorize(ROLES.SUPER_ADMIN, ROLES.ADMIN, 'import.view', 'import.upload'));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => {
    const ext = (file.originalname || '').toLowerCase();
    if (ext.endsWith('.xlsx') || file.mimetype === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet') {
      return cb(null, true);
    }
    return cb(new ApiError(400, 'Please upload a valid Excel (.xlsx) file'));
  },
});

// Unwrap ExcelJS formula/richText cell values cleanly
function rawCell(val) {
  if (val === undefined || val === null) return '';
  if (typeof val === 'object') {
    if (val instanceof Date) return val;
    if (Array.isArray(val.richText)) return val.richText.map((t) => t.text).join('').trim();
    if (val.result !== undefined) return rawCell(val.result);
    if (val.text !== undefined) return String(val.text).trim();
  }
  return val;
}

function normHeader(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function parseExcelDate(val, tz) {
  if (val === '' || val === null || val === undefined) return { ok: false, display: '' };
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    // ExcelJS stores date cells at UTC midnight
    const dt = DateTime.fromJSDate(val, { zone: 'utc' });
    const iso = dt.toFormat('yyyy-LL-dd');
    return { ok: true, iso, display: dt.toFormat('dd-LL-yyyy'), obj: DateTime.fromISO(iso, { zone: tz }).startOf('day').toJSDate() };
  }
  if (typeof val === 'number' && Number.isFinite(val)) {
    // Excel 1900 epoch serial number
    const epoch = DateTime.fromObject({ year: 1899, month: 12, day: 30 }, { zone: 'utc' });
    const dt = epoch.plus({ days: Math.floor(val) });
    if (!dt.isValid) return { ok: false, display: String(val) };
    const iso = dt.toFormat('yyyy-LL-dd');
    return { ok: true, iso, display: dt.toFormat('dd-LL-yyyy'), obj: DateTime.fromISO(iso, { zone: tz }).startOf('day').toJSDate() };
  }
  const s = String(val).trim();
  // Match DD-MM-YYYY or DD/MM/YYYY
  let m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (m) {
    const dt = DateTime.fromObject({ day: Number(m[1]), month: Number(m[2]), year: Number(m[3]) }, { zone: tz });
    if (dt.isValid) return { ok: true, iso: dt.toFormat('yyyy-LL-dd'), display: dt.toFormat('dd-LL-yyyy'), obj: dt.startOf('day').toJSDate() };
    return { ok: false, display: s };
  }
  // Match YYYY-MM-DD
  m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (m) {
    const dt = DateTime.fromObject({ year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) }, { zone: tz });
    if (dt.isValid) return { ok: true, iso: dt.toFormat('yyyy-LL-dd'), display: dt.toFormat('dd-LL-yyyy'), obj: dt.startOf('day').toJSDate() };
    return { ok: false, display: s };
  }
  return { ok: false, display: s };
}

function parseExcelTime(val) {
  if (val === '' || val === null || val === undefined) return { ok: false, empty: true, value: '', display: '' };
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    const hh = String(val.getUTCHours()).padStart(2, '0');
    const mm = String(val.getUTCMinutes()).padStart(2, '0');
    return { ok: true, value: `${hh}:${mm}`, display: `${hh}:${mm}` };
  }
  if (typeof val === 'number' && val >= 0 && val < 10) {
    const frac = val % 1;
    const totalMins = Math.round(frac * 24 * 60) % (24 * 60);
    const hh = String(Math.floor(totalMins / 60)).padStart(2, '0');
    const mm = String(totalMins % 60).padStart(2, '0');
    return { ok: true, value: `${hh}:${mm}`, display: `${hh}:${mm}` };
  }
  const s = String(val).trim();
  let m = s.match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?$/i);
  if (!m) return { ok: false, value: '', display: s };
  let h = Number(m[1]);
  const min = Number(m[2]);
  const ap = (m[3] || '').toUpperCase();
  if (min < 0 || min > 59) return { ok: false, value: '', display: s };
  if (ap === 'PM' && h < 12) h += 12;
  if (ap === 'AM' && h === 12) h = 0;
  if (h < 0 || h > 23) return { ok: false, value: '', display: s };
  const hhmm = `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
  return { ok: true, value: hhmm, display: hhmm };
}

function parseWholeNumber(val, { allowEmpty = false } = {}) {
  if (val === '' || val === null || val === undefined) {
    return allowEmpty ? { ok: true, empty: true, value: 0, display: '' } : { ok: false, empty: true, display: '' };
  }
  if (typeof val === 'number') {
    if (!Number.isFinite(val) || !Number.isInteger(val) || val < 0) return { ok: false, display: String(val) };
    return { ok: true, value: val, display: String(val) };
  }
  const s = String(val).trim();
  if (!/^\d+$/.test(s)) return { ok: false, display: s };
  const n = Number(s);
  if (!Number.isSafeInteger(n) || n < 0) return { ok: false, display: s };
  return { ok: true, value: n, display: s };
}

function matchShift(raw, shifts) {
  const key = String(raw || '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (!key) return null;
  // 1) Exact case-insensitive match
  let found = shifts.find((s) => s.name.trim().toLowerCase().replace(/\s+/g, ' ') === key);
  if (found) return found;
  // 2) Match "A Shift" / "Shift A" / "A" against "Morning Shift (A)"
  const codeMatch = key.match(/^([a-z0-9])\s*shift$|^shift\s*([a-z0-9])$|^([a-z0-9])$/i);
  if (codeMatch) {
    const code = (codeMatch[1] || codeMatch[2] || codeMatch[3]).toLowerCase();
    const candidates = shifts.filter((s) => {
      const n = s.name.toLowerCase();
      return n.includes(`(${code})`) || n.startsWith(`${code} shift`) || n === code;
    });
    if (candidates.length === 1) return candidates[0];
  }
  return null;
}

function makeBatchCode() {
  const stamp = DateTime.now().setZone('Asia/Kolkata').toFormat('yyyyLLdd');
  return `IMP-${stamp}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
}

// =========================================================================
// 1. DOWNLOAD BULK TRIP EXCEL TEMPLATE
// =========================================================================
router.get(
  '/template',
  asyncHandler(async (req, res) => {
    const [buses, routes, shifts] = await Promise.all([
      Bus.find({ isActive: true }).sort({ regNo: 1 }).select('regNo vehicleType capacity').lean(),
      RouteModel.find({ isActive: true }).sort({ name: 1 }).select('name code distanceKm').lean(),
      Shift.find({ isActive: true }).sort({ name: 1 }).select('name startTime endTime').lean(),
    ]);

    const wb = new ExcelJS.Workbook();
    wb.creator = 'Transport Management System';

    const ws = wb.addWorksheet('Transport Data', { views: [{ state: 'frozen', ySplit: 1 }] });
    const headers = [
      'Date',
      'Vehicle No',
      'Assigned Route',
      'Shift',
      'IN Time',
      'IN Count',
      'OUT Time',
      'OUT Count',
      'Trip Ref',
    ];
    const hRow = ws.addRow(headers);
    hRow.eachCell((cell) => {
      cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF7C3AED' } };
      cell.alignment = { horizontal: 'center', vertical: 'middle' };
    });
    hRow.height = 24;

    // Sample row using actual master entries if available (marked clearly in Instructions)
    const sampleBus = buses[0]?.regNo || 'TS09AB1234';
    const sampleRoute = routes[0]?.name || 'Route A';
    const sampleShift = shifts[0]?.name || 'A Shift';
    ws.addRow(['01-01-2027', sampleBus, sampleRoute, sampleShift, '06:30', 42, '14:30', 40, 'T1']);

    ws.columns = [
      { width: 15 },
      { width: 18 },
      { width: 28 },
      { width: 22 },
      { width: 12 },
      { width: 12 },
      { width: 12 },
      { width: 12 },
      { width: 14 },
    ];
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: headers.length } };

    // Instructions & Master Reference Sheet
    const ref = wb.addWorksheet('Master Reference');
    ref.addRow(['Transport Bulk Upload – Instructions & Valid Master Values']).font = { bold: true, size: 13, color: { argb: 'FF7C3AED' } };
    ref.addRow([]);
    ref.addRow(['1. Delete the sample row on Sheet 1 before uploading real data.']);
    ref.addRow(['2. Date format: DD-MM-YYYY (example: 01-01-2027). Past dates are supported.']);
    ref.addRow(['3. Vehicle No must match an existing vehicle in Vehicle Master (do not invent new numbers).']);
    ref.addRow(['4. Assigned Route must match Route Name or Route Code from Route Master.']);
    ref.addRow(['5. Shift must match a Shift Name from Shift Master.']);
    ref.addRow(['6. IN Time / OUT Time format: 24-hour HH:mm (example: 06:30, 14:30, 22:00).']);
    ref.addRow(['7. IN Count / OUT Count must be non-negative whole numbers (0, 1, 2...).']);
    ref.addRow(['8. Trip Ref is optional — use T1, T2, etc. when the same vehicle has multiple trips in the same shift/route.']);
    ref.addRow([]);

    ref.addRow(['Active Vehicles', 'Type', 'Seat Capacity', '', 'Active Routes', 'Code', 'Distance (KM)', '', 'Active Shifts', 'Start', 'End']).font = { bold: true };
    const maxLen = Math.max(buses.length, routes.length, shifts.length);
    for (let i = 0; i < maxLen; i += 1) {
      ref.addRow([
        buses[i]?.regNo || '',
        buses[i]?.vehicleType || 'Not Set',
        buses[i]?.capacity ?? 'Not Set',
        '',
        routes[i]?.name || '',
        routes[i]?.code || '',
        routes[i]?.distanceKm ?? '',
        '',
        shifts[i]?.name || '',
        shifts[i]?.startTime || '',
        shifts[i]?.endTime || '',
      ]);
    }
    ref.columns.forEach((c) => { c.width = 20; });

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="Transport_Bulk_Upload_Template.xlsx"');
    await wb.xlsx.write(res);
    res.end();
  })
);

// =========================================================================
// 2. VALIDATE UPLOADED EXCEL (NO RECORDS INSERTED YET)
// =========================================================================
router.post(
  '/validate',
  authorize(ROLES.SUPER_ADMIN, ROLES.ADMIN, 'import.upload'),
  upload.single('file'),
  asyncHandler(async (req, res) => {
    if (!req.file) throw new ApiError(400, 'Please choose an Excel (.xlsx) file to upload');

    const settings = await Setting.get();
    const tz = settings.timezone || 'Asia/Kolkata';
    const fileHash = crypto.createHash('sha256').update(req.file.buffer).digest('hex');

    const priorSameFile = await ImportBatch.findOne({
      fileHash,
      uploadType: 'TRIPS',
      status: { $in: ['IMPORTED', 'PARTIAL_IMPORT'] },
    }).lean();

    const wb = new ExcelJS.Workbook();
    try {
      await wb.xlsx.load(req.file.buffer);
    } catch {
      throw new ApiError(400, 'Could not read Excel file. Make sure it is a valid .xlsx workbook.');
    }

    const ws = wb.worksheets[0];
    if (!ws || ws.rowCount < 2) {
      throw new ApiError(400, 'Excel sheet is empty or contains no data rows.');
    }

    // Map headers flexibly
    const colMap = {};
    ws.getRow(1).eachCell((cell, colIdx) => {
      const h = normHeader(rawCell(cell.value));
      if (['date', 'tripdate'].includes(h)) colMap.date = colIdx;
      else if (['vehicleno', 'vehiclenumber', 'busno', 'busnumber', 'regno'].includes(h)) colMap.vehicleNo = colIdx;
      else if (['assignedroute', 'route', 'routename', 'routecode'].includes(h)) colMap.route = colIdx;
      else if (['shift', 'shiftname'].includes(h)) colMap.shift = colIdx;
      else if (['intime', 'entrytime'].includes(h)) colMap.inTime = colIdx;
      else if (['incount', 'inheadcount', 'entrycount'].includes(h)) colMap.inCount = colIdx;
      else if (['outtime', 'exittime'].includes(h)) colMap.outTime = colIdx;
      else if (['outcount', 'outheadcount', 'exitcount'].includes(h)) colMap.outCount = colIdx;
      else if (['tripref', 'tripreference', 'tripno', 'tripid'].includes(h)) colMap.tripRef = colIdx;
      else if (['vehicletype', 'type'].includes(h)) colMap.vehicleType = colIdx;
    });

    const requiredCols = ['date', 'vehicleNo', 'route', 'shift', 'inTime', 'inCount'];
    const missingCols = requiredCols.filter((k) => !colMap[k]);
    if (missingCols.length) {
      throw new ApiError(400, `Missing required column(s) in Excel header row: ${missingCols.join(', ')}. Download the template to check exact headings.`);
    }

    // Load masters into fast lookup maps
    const [buses, routes, shifts] = await Promise.all([
      Bus.find().lean(),
      RouteModel.find().lean(),
      Shift.find().lean(),
    ]);

    const busMap = new Map(buses.map((b) => [b.regNoKey, b]));
    const routeByName = new Map(routes.map((r) => [r.name.trim().toLowerCase(), r]));
    const routeByCode = new Map(routes.filter((r) => r.code).map((r) => [r.code.trim().toLowerCase(), r]));

    const parsedCandidates = [];
    const errors = [];
    const duplicates = [];
    const seenInFile = new Set();
    let totalRows = 0;

    for (let r = 2; r <= ws.rowCount; r += 1) {
      const row = ws.getRow(r);
      const getVal = (k) => (colMap[k] ? rawCell(row.getCell(colMap[k]).value) : '');

      // Skip completely blank trailing rows
      const anyVal = Object.keys(colMap).some((k) => String(getVal(k) ?? '').trim() !== '');
      if (!anyVal) continue;

      totalRows += 1;
      const rowErrors = [];

      // Date
      const dRes = parseExcelDate(getVal('date'), tz);
      if (!dRes.ok) {
        rowErrors.push({ row: r, field: 'Date', value: dRes.display, issue: dRes.display ? 'Invalid Date (use DD-MM-YYYY)' : 'Date is required', type: 'ERROR' });
      }

      // Vehicle No (must exist in Vehicle Master)
      const rawVehicle = String(getVal('vehicleNo') ?? '').trim();
      const vKey = Bus.normalizeReg(rawVehicle);
      const bus = vKey ? busMap.get(vKey) : null;
      if (!rawVehicle) {
        rowErrors.push({ row: r, field: 'Vehicle No', value: '', issue: 'Vehicle No is required', type: 'ERROR' });
      } else if (!bus) {
        rowErrors.push({ row: r, field: 'Vehicle No', value: rawVehicle, issue: 'Vehicle Not Found', type: 'ERROR' });
      } else if (!bus.isActive) {
        rowErrors.push({ row: r, field: 'Vehicle No', value: rawVehicle, issue: 'Vehicle is Inactive in Master', type: 'ERROR' });
      }

      // Optional Vehicle Type check if column supplied
      const rawType = String(getVal('vehicleType') ?? '').trim();
      if (rawType && bus && bus.vehicleType && rawType.toLowerCase() !== bus.vehicleType.toLowerCase()) {
        rowErrors.push({ row: r, field: 'Vehicle Type', value: rawType, issue: `Mismatch with master (${bus.vehicleType})`, type: 'ERROR' });
      }

      // Route (must exist in Route Master)
      const rawRoute = String(getVal('route') ?? '').trim();
      const rKey = rawRoute.toLowerCase();
      const route = rawRoute ? routeByName.get(rKey) || routeByCode.get(rKey) : null;
      if (!rawRoute) {
        rowErrors.push({ row: r, field: 'Assigned Route', value: '', issue: 'Assigned Route is required', type: 'ERROR' });
      } else if (!route) {
        rowErrors.push({ row: r, field: 'Assigned Route', value: rawRoute, issue: 'Route Not Found', type: 'ERROR' });
      } else if (!route.isActive) {
        rowErrors.push({ row: r, field: 'Assigned Route', value: rawRoute, issue: 'Route is Inactive in Master', type: 'ERROR' });
      }

      // Shift (must exist in Shift Master)
      const rawShift = String(getVal('shift') ?? '').trim();
      const shift = rawShift ? matchShift(rawShift, shifts) : null;
      if (!rawShift) {
        rowErrors.push({ row: r, field: 'Shift', value: '', issue: 'Shift is required', type: 'ERROR' });
      } else if (!shift) {
        rowErrors.push({ row: r, field: 'Shift', value: rawShift, issue: 'Invalid Shift', type: 'ERROR' });
      } else if (!shift.isActive) {
        rowErrors.push({ row: r, field: 'Shift', value: rawShift, issue: 'Shift is Inactive in Master', type: 'ERROR' });
      }

      // IN Time & OUT Time
      const inT = parseExcelTime(getVal('inTime'));
      if (!inT.ok) {
        rowErrors.push({ row: r, field: 'IN Time', value: inT.display, issue: inT.empty ? 'IN Time is required' : 'Invalid Time (use HH:mm)', type: 'ERROR' });
      }
      const outT = parseExcelTime(getVal('outTime'));
      if (!outT.empty && !outT.ok) {
        rowErrors.push({ row: r, field: 'OUT Time', value: outT.display, issue: 'Invalid Time (use HH:mm)', type: 'ERROR' });
      }

      // IN Count & OUT Count
      const inC = parseWholeNumber(getVal('inCount'), { allowEmpty: false });
      if (!inC.ok) {
        rowErrors.push({ row: r, field: 'IN Count', value: inC.display, issue: inC.empty ? 'IN Count is required' : 'Invalid Number', type: 'ERROR' });
      }
      const outC = parseWholeNumber(getVal('outCount'), { allowEmpty: true });
      if (!outC.ok) {
        rowErrors.push({ row: r, field: 'OUT Count', value: outC.display, issue: 'Invalid Number', type: 'ERROR' });
      }

      if (rowErrors.length > 0) {
        errors.push(...rowErrors);
        continue;
      }

      const tripRef = String(getVal('tripRef') ?? '').trim().slice(0, 60);
      const dedupKey = TripRecord.buildDedupKey({
        tripDate: dRes.iso,
        vehicleKey: bus.regNoKey,
        shiftId: String(shift._id),
        routeId: String(route._id),
        tripRef,
        inTime: inT.value,
        outTime: outT.value || '',
      });

      if (seenInFile.has(dedupKey)) {
        duplicates.push({
          row: r,
          field: 'Trip',
          value: `${dRes.display} / ${bus.regNo} / ${shift.name} / ${route.name}${tripRef ? ` / ${tripRef}` : ` / ${inT.value}`}`,
          issue: 'Duplicate record inside Excel file',
          type: 'DUPLICATE',
        });
        continue;
      }
      seenInFile.add(dedupKey);

      parsedCandidates.push({
        rowNum: r,
        tripDate: dRes.iso,
        dateDisplay: dRes.display,
        tripDateObj: dRes.obj,
        bus: bus._id,
        vehicleNo: bus.regNo,
        vehicleKey: bus.regNoKey,
        vehicleType: bus.vehicleType || null,
        seatCapacity: bus.capacity ?? null,
        route: route._id,
        routeName: route.name,
        routeCode: route.code || null,
        tripKm: route.distanceKm,
        shift: shift._id,
        shiftName: shift.name,
        inTime: inT.value,
        inCount: inC.value,
        outTime: outT.value || '',
        outCount: outC.value,
        tripRef,
        dedupKey,
      });
    }

    if (totalRows === 0) throw new ApiError(400, 'No data rows found in the uploaded Excel file.');

    // Check duplicates against existing TripRecord database entries
    const keys = parsedCandidates.map((c) => c.dedupKey);
    const existingKeys = new Set(
      keys.length
        ? (await TripRecord.find({ dedupKey: { $in: keys } }).select('dedupKey').lean()).map((x) => x.dedupKey)
        : []
    );

    const validRows = [];
    for (const c of parsedCandidates) {
      if (existingKeys.has(c.dedupKey)) {
        duplicates.push({
          row: c.rowNum,
          field: 'Trip',
          value: `${c.dateDisplay} / ${c.vehicleNo} / ${c.shiftName} / ${c.routeName}${c.tripRef ? ` / ${c.tripRef}` : ` / ${c.inTime}`}`,
          issue: 'Duplicate record already exists in database',
          type: 'DUPLICATE',
        });
      } else {
        validRows.push(c);
      }
    }

    const batch = await ImportBatch.create({
      batchCode: makeBatchCode(),
      fileName: req.file.originalname,
      fileHash,
      uploadType: 'TRIPS',
      status: 'VALIDATED',
      totalRows,
      validCount: validRows.length,
      invalidCount: new Set(errors.map((e) => e.row)).size,
      duplicateCount: duplicates.length,
      duplicateFileWarning: !!priorSameFile,
      errors: errors.slice(0, 5000),
      duplicates: duplicates.slice(0, 5000),
      stagedRows: validRows,
      uploadedBy: req.user._id,
      uploadedByName: req.user.name || req.user.username,
      uploadedByRole: req.user.role,
    });

    await logActivity(req, 'BULK_IMPORT_VALIDATE', {
      entity: 'ImportBatch',
      entityId: batch._id,
      meta: { fileName: batch.fileName, totalRows, validCount: batch.validCount, invalidCount: batch.invalidCount, duplicateCount: batch.duplicateCount },
    });

    res.json({
      batchId: batch._id,
      batchCode: batch.batchCode,
      fileName: batch.fileName,
      totalRecords: totalRows,
      validRecords: validRows.length,
      invalidRecords: batch.invalidCount,
      duplicateRecords: duplicates.length,
      duplicateFileWarning: !!priorSameFile,
      errors: batch.errors,
      duplicates: batch.duplicates,
      preview: validRows.slice(0, 200).map(({ rowNum, dateDisplay, vehicleNo, vehicleType, seatCapacity, routeName, tripKm, shiftName, inTime, inCount, outTime, outCount, tripRef }) => ({
        row: rowNum,
        date: dateDisplay,
        vehicleNo,
        vehicleType: vehicleType || 'Not Set',
        seatCapacity,
        route: routeName,
        tripKm,
        shift: shiftName,
        inTime,
        inCount,
        outTime,
        outCount,
        tripRef,
      })),
    });
  })
);

// =========================================================================
// 3. CONFIRM IMPORT (WITH TRANSACTION & DUPLICATE PROTECTION)
// =========================================================================
router.post(
  '/:batchId/confirm',
  authorize(ROLES.SUPER_ADMIN, ROLES.ADMIN, 'import.upload'),
  asyncHandler(async (req, res) => {
    const batch = await ImportBatch.findById(v.objectId(req.params.batchId, 'Batch id')).select('+stagedRows');
    if (!batch) throw new ApiError(404, 'Import batch not found');
    if (batch.status === 'IMPORTED' || batch.status === 'PARTIAL_IMPORT') {
      throw new ApiError(409, 'This batch has already been imported.');
    }

    const importValidOnly = v.bool(req.body.importValidOnly);
    if (batch.invalidCount > 0 && !importValidOnly) {
      throw new ApiError(400, 'File contains invalid records. Rectify errors and re-upload, or explicitly choose "Import Valid Records Only".');
    }

    const docs = (batch.stagedRows || []).map((row) => ({
      tripDate: row.tripDate,
      tripDateObj: new Date(row.tripDateObj),
      bus: row.bus,
      vehicleNo: row.vehicleNo,
      vehicleKey: row.vehicleKey,
      vehicleType: row.vehicleType,
      seatCapacity: row.seatCapacity,
      route: row.route,
      routeName: row.routeName,
      routeCode: row.routeCode,
      tripKm: row.tripKm,
      shift: row.shift,
      shiftName: row.shiftName,
      inTime: row.inTime,
      inCount: row.inCount,
      outTime: row.outTime,
      outCount: row.outCount,
      tripRef: row.tripRef || '',
      dedupKey: row.dedupKey,
      batchId: batch._id,
      source: 'EXCEL_IMPORT',
      uploadedBy: req.user._id,
      uploadedByName: req.user.name || req.user.username,
    }));

    if (!docs.length) {
      throw new ApiError(400, 'No valid new records available to import.');
    }

    let importedCount = 0;
    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        const inserted = await TripRecord.insertMany(docs, { session, ordered: true });
        importedCount = inserted.length;
        batch.importedCount = importedCount;
        batch.status = batch.invalidCount > 0 ? 'PARTIAL_IMPORT' : 'IMPORTED';
        batch.importedAt = new Date();
        batch.stagedRows = [];
        await batch.save({ session });
      });
    } catch (err) {
      // Handle standalone MongoDB without replica-set transactions gracefully
      if (err && /Transaction numbers are only allowed on a replica set/i.test(err.message || '')) {
        try {
          const inserted = await TripRecord.insertMany(docs, { ordered: false });
          importedCount = inserted.length;
        } catch (bulkErr) {
          if (bulkErr.code === 11000 && Array.isArray(bulkErr.insertedDocs)) {
            importedCount = bulkErr.insertedDocs.length;
          } else {
            throw bulkErr;
          }
        }
        batch.importedCount = importedCount;
        batch.status = batch.invalidCount > 0 ? 'PARTIAL_IMPORT' : 'IMPORTED';
        batch.importedAt = new Date();
        batch.stagedRows = [];
        await batch.save();
      } else if (err && err.code === 11000) {
        throw new ApiError(409, 'One or more records already exist in the database. Please re-validate the file.');
      } else {
        throw err;
      }
    } finally {
      await session.endSession();
    }

    await logActivity(req, 'BULK_IMPORT_CONFIRM', {
      entity: 'ImportBatch',
      entityId: batch._id,
      meta: { fileName: batch.fileName, importedCount, invalidCount: batch.invalidCount, duplicateCount: batch.duplicateCount, status: batch.status },
    });

    res.json({
      message: `Successfully imported ${importedCount} record(s).`,
      importedCount,
      status: batch.status,
      batch: batch.toJSON(),
    });
  })
);

// =========================================================================
// 4. DOWNLOAD ERROR EXCEL
// =========================================================================
router.get(
  '/:batchId/errors/excel',
  asyncHandler(async (req, res) => {
    const batch = await ImportBatch.findById(v.objectId(req.params.batchId, 'Batch id')).lean();
    if (!batch) throw new ApiError(404, 'Import batch not found');

    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Validation Errors', { views: [{ state: 'frozen', ySplit: 1 }] });
    const h = ws.addRow(['Row', 'Field', 'Uploaded Value', 'Issue', 'Type']);
    h.eachCell((cell) => {
      cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDC2626' } };
    });

    const combined = [...(batch.errors || []), ...(batch.duplicates || [])].sort((a, b) => a.row - b.row);
    combined.forEach((e) => {
      const r = ws.addRow([e.row, e.field, e.value, e.issue, e.type]);
      if (e.type === 'DUPLICATE') {
        r.getCell(5).font = { bold: true, color: { argb: 'FFB45309' } };
      } else {
        r.getCell(5).font = { bold: true, color: { argb: 'FFDC2626' } };
      }
    });

    ws.columns = [{ width: 8 }, { width: 18 }, { width: 32 }, { width: 42 }, { width: 14 }];
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: Math.max(1, combined.length + 1), column: 5 } };

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="Validation_Errors_${batch.batchCode}.xlsx"`);
    await wb.xlsx.write(res);
    res.end();
  })
);

// =========================================================================
// 5. IMPORT HISTORY
// =========================================================================
router.get(
  '/history',
  asyncHandler(async (req, res) => {
    const items = await ImportBatch.find()
      .select('-errors -duplicates -stagedRows')
      .sort({ createdAt: -1 })
      .limit(200)
      .lean();
    res.json({ items });
  })
);

router.get(
  '/history/:batchId',
  asyncHandler(async (req, res) => {
    const batch = await ImportBatch.findById(v.objectId(req.params.batchId, 'Batch id')).lean();
    if (!batch) throw new ApiError(404, 'Import batch not found');
    delete batch.stagedRows;
    res.json({ batch });
  })
);

// =========================================================================
// 6. VEHICLE MASTER EXCEL TEMPLATE & IMPORT (SUPER ADMIN)
// =========================================================================
router.get(
  '/vehicles/template',
  asyncHandler(async (req, res) => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Vehicles', { views: [{ state: 'frozen', ySplit: 1 }] });
    const h = ws.addRow(['Vehicle Number', 'Vehicle Type', 'Seat Capacity', 'Status', 'Label', 'Default Route']);
    h.eachCell((cell) => {
      cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF7C3AED' } };
    });
    ws.addRow(['TS09AB1234', 'Bus', 50, 'Active', 'Staff Shuttle 1', '']);
    ws.addRow(['TS09CD5678', 'Mini Bus', 25, 'Active', 'Plant Express', '']);
    ws.columns = [{ width: 20 }, { width: 16 }, { width: 15 }, { width: 12 }, { width: 24 }, { width: 24 }];
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="Vehicle_Master_Template.xlsx"');
    await wb.xlsx.write(res);
    res.end();
  })
);

router.post(
  '/vehicles/import',
  authorize(ROLES.SUPER_ADMIN),
  upload.single('file'),
  asyncHandler(async (req, res) => {
    if (!req.file) throw new ApiError(400, 'Please choose a Vehicle Master Excel (.xlsx) file');
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(req.file.buffer);
    const ws = wb.worksheets[0];
    if (!ws || ws.rowCount < 2) throw new ApiError(400, 'Vehicle Excel file is empty');

    const colMap = {};
    ws.getRow(1).eachCell((cell, idx) => {
      const h = normHeader(rawCell(cell.value));
      if (['vehiclenumber', 'vehicleno', 'regno', 'busno'].includes(h)) colMap.regNo = idx;
      else if (['vehicletype', 'type'].includes(h)) colMap.vehicleType = idx;
      else if (['seatcapacity', 'capacity', 'seats'].includes(h)) colMap.capacity = idx;
      else if (['status', 'active', 'isactive'].includes(h)) colMap.status = idx;
      else if (['label', 'name', 'busname'].includes(h)) colMap.name = idx;
      else if (['defaultroute', 'route', 'assignedroute'].includes(h)) colMap.route = idx;
    });
    if (!colMap.regNo || !colMap.vehicleType || !colMap.capacity) {
      throw new ApiError(400, 'Excel must include columns: Vehicle Number, Vehicle Type, Seat Capacity');
    }

    const routes = await RouteModel.find().lean();
    const rByName = new Map(routes.map((r) => [r.name.trim().toLowerCase(), r._id]));
    const rByCode = new Map(routes.filter((r) => r.code).map((r) => [r.code.trim().toLowerCase(), r._id]));

    let created = 0;
    let updated = 0;
    const errors = [];

    for (let r = 2; r <= ws.rowCount; r += 1) {
      const row = ws.getRow(r);
      const getVal = (k) => (colMap[k] ? rawCell(row.getCell(colMap[k]).value) : '');
      const regNo = String(getVal('regNo') ?? '').trim();
      const vehicleType = String(getVal('vehicleType') ?? '').trim();
      const capRes = parseWholeNumber(getVal('capacity'));
      if (!regNo && !vehicleType && capRes.empty) continue;

      if (!regNo || regNo.length < 4) {
        errors.push({ row: r, field: 'Vehicle Number', value: regNo, issue: 'Invalid Vehicle Number' });
        continue;
      }
      if (!vehicleType) {
        errors.push({ row: r, field: 'Vehicle Type', value: '', issue: 'Vehicle Type is required' });
        continue;
      }
      if (!capRes.ok || capRes.value < 1 || capRes.value > 500) {
        errors.push({ row: r, field: 'Seat Capacity', value: capRes.display, issue: 'Capacity must be a whole number (1–500)' });
        continue;
      }

      const statusRaw = String(getVal('status') ?? 'Active').trim().toLowerCase();
      const isActive = !['inactive', '0', 'false', 'no'].includes(statusRaw);
      const routeRaw = String(getVal('route') ?? '').trim().toLowerCase();
      let routeId = null;
      if (routeRaw) {
        routeId = rByName.get(routeRaw) || rByCode.get(routeRaw) || null;
        if (!routeId) {
          errors.push({ row: r, field: 'Default Route', value: routeRaw, issue: 'Route Not Found' });
          continue;
        }
      }

      const key = Bus.normalizeReg(regNo);
      const existing = await Bus.findOne({ regNoKey: key });
      if (existing) {
        existing.vehicleType = vehicleType;
        existing.capacity = capRes.value;
        existing.isActive = isActive;
        if (getVal('name')) existing.name = String(getVal('name')).trim().slice(0, 120);
        if (routeId) existing.route = routeId;
        await existing.save();
        updated += 1;
      } else {
        await Bus.create({
          regNo,
          name: String(getVal('name') ?? '').trim().slice(0, 120),
          vehicleType,
          capacity: capRes.value,
          isActive,
          route: routeId,
          qrId: crypto.randomBytes(12).toString('base64url'),
          createdBy: req.user._id,
        });
        created += 1;
      }
    }

    await logActivity(req, 'VEHICLE_MASTER_IMPORT', { entity: 'Bus', meta: { fileName: req.file.originalname, created, updated, errors: errors.length } });
    res.json({ created, updated, errorCount: errors.length, errors });
  })
);

module.exports = router;
