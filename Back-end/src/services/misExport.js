const fs = require('fs');
const path = require('path');
const ExcelJS = require('exceljs');
const { buildVehicleVerificationReport, buildConsolidatedMisReport } = require('./misReports');

const UPLOAD_DIR = path.join(__dirname, '..', '..', 'uploads');
const hex = (c) => (c || '#7c3aed').replace('#', '').toUpperCase();

function attachLogo(wb, ws, settings) {
  if (!settings?.logoFile) return;
  const p = path.join(UPLOAD_DIR, path.basename(settings.logoFile));
  if (!fs.existsSync(p)) return;
  try {
    const ext = path.extname(p).toLowerCase() === '.png' ? 'png' : 'jpeg';
    const id = wb.addImage({ buffer: fs.readFileSync(p), extension: ext });
    ws.addImage(id, { tl: { col: 0, row: 0 }, ext: { width: 100, height: 40 } });
  } catch { /* ignore unreadable logo */ }
}

function addSheetHeader(wb, ws, settings, title, filters, generatedAt, colCount) {
  attachLogo(wb, ws, settings);
  const primary = 'FF' + hex(settings?.primaryColor);
  ws.getCell('C1').value = settings?.appName || 'TRANSPORT MANAGEMENT SYSTEM';
  ws.getCell('C1').font = { bold: true, size: 14, color: { argb: primary } };
  ws.getCell('C2').value = title;
  ws.getCell('C2').font = { bold: true, size: 12 };
  ws.getCell('C3').value = filters;
  ws.getCell('C4').value = `Generated: ${generatedAt}`;
  ws.getCell('C4').font = { color: { argb: 'FF6B7280' }, size: 10 };
  return primary;
}

function styleHeaderRow(row, primary) {
  row.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: primary } };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = { bottom: { style: 'thin', color: { argb: 'FFD1D5DB' } } };
  });
  row.height = 24;
}

/**
 * Generates the 5-sheet Consolidated Transport MIS Excel Workbook:
 *  Sheet 1: Daily Vehicle Count
 *  Sheet 2: Shift-wise Headcount
 *  Sheet 3: Capacity Utilisation
 *  Sheet 4: Vehicle Verification Details
 *  Sheet 5: Summary
 */
async function exportConsolidatedExcel(query, settings, res) {
  const [mis, verif] = await Promise.all([
    buildConsolidatedMisReport(query, settings),
    buildVehicleVerificationReport(query, settings),
  ]);

  const wb = new ExcelJS.Workbook();
  wb.creator = settings?.appName || 'TRANSPORT MANAGEMENT SYSTEM';
  wb.created = new Date();

  // ---------------- SHEET 1: DAILY VEHICLE COUNT ----------------
  const s1 = wb.addWorksheet('Daily Vehicle Count', { views: [{ state: 'frozen', ySplit: 6 }] });
  const p = addSheetHeader(wb, s1, settings, 'Daily Vehicle Count (Distinct Vehicles)', mis.filters, mis.generatedAt, 8);
  const h1 = s1.getRow(6);
  ['Date', 'Day', 'Shift', 'Bus Count', 'Mini Bus Count', 'Van Count', 'Other Count', 'Total Vehicles'].forEach((t, i) => {
    h1.getCell(i + 1).value = t;
  });
  styleHeaderRow(h1, p);

  mis.sectionA.forEach((r, idx) => {
    const row = s1.getRow(7 + idx);
    row.values = [r.date, r.day, r.shift, r.busCount, r.miniBusCount, r.vanCount, r.otherCount, r.totalVehicles];
    for (let c = 4; c <= 8; c += 1) {
      row.getCell(c).numFmt = '#,##0';
      row.getCell(c).alignment = { horizontal: 'right' };
    }
    if (idx % 2) row.eachCell((cell) => { cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF9F8FF' } }; });
  });
  s1.columns = [{ width: 14 }, { width: 13 }, { width: 22 }, { width: 12 }, { width: 15 }, { width: 12 }, { width: 12 }, { width: 15 }];
  if (mis.sectionA.length) s1.autoFilter = { from: { row: 6, column: 1 }, to: { row: 6 + mis.sectionA.length, column: 8 } };

  // ---------------- SHEET 2: SHIFT-WISE HEADCOUNT ----------------
  const s2 = wb.addWorksheet('Shift-wise Headcount', { views: [{ state: 'frozen', ySplit: 6 }] });
  addSheetHeader(wb, s2, settings, 'Shift-wise Headcount (IN & OUT Separate)', mis.filters, mis.generatedAt, 4);
  const h2 = s2.getRow(6);
  ['Date', 'Shift', 'IN Headcount', 'OUT Headcount'].forEach((t, i) => { h2.getCell(i + 1).value = t; });
  styleHeaderRow(h2, p);

  mis.sectionB.forEach((r, idx) => {
    const row = s2.getRow(7 + idx);
    row.values = [r.date, r.shift, r.inHeadcount, r.outHeadcount];
    row.getCell(3).numFmt = '#,##0';
    row.getCell(4).numFmt = '#,##0';
    row.getCell(3).alignment = { horizontal: 'right' };
    row.getCell(4).alignment = { horizontal: 'right' };
    if (idx % 2) row.eachCell((cell) => { cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF9F8FF' } }; });
  });
  s2.columns = [{ width: 14 }, { width: 24 }, { width: 16 }, { width: 16 }];
  if (mis.sectionB.length) s2.autoFilter = { from: { row: 6, column: 1 }, to: { row: 6 + mis.sectionB.length, column: 4 } };

  // ---------------- SHEET 3: CAPACITY UTILISATION ----------------
  const s3 = wb.addWorksheet('Capacity Utilisation', { views: [{ state: 'frozen', ySplit: 6 }] });
  addSheetHeader(wb, s3, settings, 'Shift-wise Seat Capacity Utilisation', mis.filters, mis.generatedAt, 7);
  const h3 = s3.getRow(6);
  ['Date', 'Shift', 'Total Seat Capacity', 'Seats Utilised (IN)', 'Available Seats', 'Utilisation %', 'Status'].forEach((t, i) => { h3.getCell(i + 1).value = t; });
  styleHeaderRow(h3, p);

  mis.sectionC.forEach((r, idx) => {
    const row = s3.getRow(7 + idx);
    row.values = [
      r.date,
      r.shift,
      r.totalSeatCapacity,
      r.seatsUtilised,
      r.availableSeats,
      r.totalSeatCapacity > 0 ? r.utilisationPct / 100 : 0,
      r.overCapacity ? 'OVER CAPACITY' : r.totalSeatCapacity === 0 ? 'Capacity Not Set' : 'Within Capacity',
    ];
    [3, 4, 5].forEach((c) => { row.getCell(c).numFmt = '#,##0'; row.getCell(c).alignment = { horizontal: 'right' }; });
    row.getCell(6).numFmt = '0.0%';
    row.getCell(6).alignment = { horizontal: 'right' };
    if (r.overCapacity) {
      row.getCell(6).font = { bold: true, color: { argb: 'FFDC2626' } };
      row.getCell(7).font = { bold: true, color: { argb: 'FFDC2626' } };
      row.eachCell((cell) => { cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF2F2' } }; });
    } else if (idx % 2) {
      row.eachCell((cell) => { cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF9F8FF' } }; });
    }
  });
  s3.columns = [{ width: 14 }, { width: 24 }, { width: 20 }, { width: 20 }, { width: 16 }, { width: 15 }, { width: 18 }];
  if (mis.sectionC.length) s3.autoFilter = { from: { row: 6, column: 1 }, to: { row: 6 + mis.sectionC.length, column: 7 } };

  // ---------------- SHEET 4: VEHICLE VERIFICATION DETAILS ----------------
  const s4 = wb.addWorksheet('Vehicle Verification Details', { views: [{ state: 'frozen', ySplit: 6 }] });
  addSheetHeader(wb, s4, settings, 'Vehicle Verification Details', verif.filters, verif.generatedAt, 7);
  const h4 = s4.getRow(6);
  ['S.No', 'Date', 'Vehicle No', 'Total KM', 'Route', 'Trip KM', 'Shift'].forEach((t, i) => { h4.getCell(i + 1).value = t; });
  styleHeaderRow(h4, p);

  verif.rows.forEach((r, idx) => {
    const row = s4.getRow(7 + idx);
    row.values = [r.sno, r.date, r.vehicleNo, r.totalKm, r.route, r.tripKm, r.shift];
    row.getCell(4).numFmt = '#,##0.00';
    row.getCell(6).numFmt = '#,##0.00';
    row.getCell(4).alignment = { horizontal: 'right' };
    row.getCell(6).alignment = { horizontal: 'right' };
    if (idx % 2) row.eachCell((cell) => { cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF9F8FF' } }; });
  });
  s4.columns = [{ width: 8 }, { width: 14 }, { width: 18 }, { width: 14 }, { width: 28 }, { width: 12 }, { width: 22 }];
  if (verif.rows.length) s4.autoFilter = { from: { row: 6, column: 1 }, to: { row: 6 + verif.rows.length, column: 7 } };

  // ---------------- SHEET 5: SUMMARY ----------------
  const s5 = wb.addWorksheet('Summary', { views: [{ state: 'frozen', ySplit: 6 }] });
  addSheetHeader(wb, s5, settings, 'Consolidated MIS Executive Summary', mis.filters, mis.generatedAt, 6);
  const d = mis.sectionD;
  s5.getRow(6).values = ['Metric', 'Value'];
  styleHeaderRow(s5.getRow(6), p);

  const kpiRows = [
    ['Total Distinct Vehicles', d.totalVehicles, '#,##0'],
    ['Total Trips', d.totalTrips, '#,##0'],
    ['Total KM (from Route Master)', d.totalKm, '#,##0.00'],
    ['Total Seat Capacity (Shift-wise Distinct)', d.totalSeatCapacity, '#,##0'],
    ['Total Seats Utilised (IN Headcount)', d.totalSeatsUtilised, '#,##0'],
    ['Total OUT Headcount', d.totalOutHeadcount, '#,##0'],
    ['Total Available Seats', d.totalAvailableSeats, '#,##0'],
    ['Overall Weighted Utilisation %', d.totalSeatCapacity > 0 ? d.overallUtilisationPct / 100 : 0, '0.0%'],
    ['Over-Capacity Shift Entries', d.overCapacityRows, '#,##0'],
  ];
  kpiRows.forEach(([label, val, fmt], idx) => {
    const r = s5.getRow(7 + idx);
    r.getCell(1).value = label;
    r.getCell(1).font = { bold: idx === 7 };
    r.getCell(2).value = val;
    r.getCell(2).numFmt = fmt;
    r.getCell(2).alignment = { horizontal: 'right' };
    if (idx === 7 && d.overCapacity) r.getCell(2).font = { bold: true, color: { argb: 'FFDC2626' } };
  });

  const shiftStart = 7 + kpiRows.length + 2;
  s5.getCell(shiftStart - 1, 1).value = 'Shift-wise Weighted Average Utilisation';
  s5.getCell(shiftStart - 1, 1).font = { bold: true, size: 12 };
  const sh = s5.getRow(shiftStart);
  ['Shift', 'Vehicle Slots', 'Seat Capacity', 'Seats Utilised (IN)', 'Available Seats', 'Weighted Utilisation %'].forEach((t, i) => {
    sh.getCell(i + 1).value = t;
  });
  styleHeaderRow(sh, p);
  d.shiftWiseAverage.forEach((sr, idx) => {
    const r = s5.getRow(shiftStart + 1 + idx);
    r.values = [
      sr.shift,
      sr.vehicleCount,
      sr.totalSeatCapacity,
      sr.totalSeatsUtilised,
      sr.availableSeats,
      sr.totalSeatCapacity > 0 ? sr.utilisationPct / 100 : 0,
    ];
    [2, 3, 4, 5].forEach((c) => { r.getCell(c).numFmt = '#,##0'; r.getCell(c).alignment = { horizontal: 'right' }; });
    r.getCell(6).numFmt = '0.0%';
    r.getCell(6).alignment = { horizontal: 'right' };
    if (sr.overCapacity) r.getCell(6).font = { bold: true, color: { argb: 'FFDC2626' } };
  });

  s5.columns = [{ width: 38 }, { width: 18 }, { width: 18 }, { width: 20 }, { width: 18 }, { width: 24 }];

  const stamp = `${mis.from}_to_${mis.to}`;
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="Consolidated_Transport_MIS_${stamp}.xlsx"`);
  await wb.xlsx.write(res);
  res.end();
}

module.exports = { exportConsolidatedExcel };
