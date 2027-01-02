const { DateTime } = require('luxon');
const Bus = require('../models/Bus');
const RouteModel = require('../models/Route');
const Shift = require('../models/Shift');
const TripRecord = require('../models/TripRecord');
const BusTransaction = require('../models/BusTransaction');
const { fmt } = require('../utils/time');

const round1 = (n) => Math.round((Number(n) || 0) * 10) / 10;
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

function parseDateFilter(val, tz, fallback) {
  if (!val) return fallback;
  const s = String(val).trim();
  let dt = DateTime.fromISO(s, { zone: tz });
  if (!dt.isValid) {
    const m = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
    if (m) dt = DateTime.fromObject({ day: Number(m[1]), month: Number(m[2]), year: Number(m[3]) }, { zone: tz });
  }
  return dt.isValid ? dt : fallback;
}

function classifyVehicleType(rawType) {
  const t = String(rawType || '').trim().toLowerCase();
  if (t === 'bus') return 'bus';
  if (t === 'mini bus' || t === 'minibus' || t === 'mini-bus') return 'miniBus';
  if (t === 'van') return 'van';
  return 'other';
}

function parseShiftIds(query) {
  if (Array.isArray(query.shiftIds)) return query.shiftIds.map(String).filter(Boolean);
  if (typeof query.shiftIds === 'string' && query.shiftIds.trim()) {
    return query.shiftIds.split(',').map((s) => s.trim()).filter(Boolean);
  }
  if (query.shiftId && String(query.shiftId).trim()) return [String(query.shiftId).trim()];
  return [];
}

/**
 * Loads unified, non-duplicate trips combining:
 *  - TripRecord (validated Excel bulk uploads / historical trips)
 *  - Completed/valid BusTransaction pairs from the live QR scanner
 * Always enriches with current Route Master distanceKm and Vehicle Master type/capacity.
 */
async function loadUnifiedTrips(query, settings) {
  const tz = settings.timezone || 'Asia/Kolkata';
  const todayDt = DateTime.now().setZone(tz);
  const fromDt = parseDateFilter(query.from, tz, todayDt.minus({ days: 29 })).startOf('day');
  const toDt = parseDateFilter(query.to, tz, todayDt).endOf('day');
  const fromIso = fromDt.toFormat('yyyy-LL-dd');
  const toIso = toDt.toFormat('yyyy-LL-dd');

  const shiftIds = parseShiftIds(query);
  const routeId = query.routeId ? String(query.routeId).trim() : '';
  const busId = query.busId ? String(query.busId).trim() : '';
  const vehicleNoFilter = query.vehicleNo ? Bus.normalizeReg(query.vehicleNo) : '';
  const vehicleTypeFilter = query.vehicleType ? String(query.vehicleType).trim().toLowerCase() : '';

  const [buses, routes, shifts, tripDocs, txnDocs] = await Promise.all([
    Bus.find().lean(),
    RouteModel.find().lean(),
    Shift.find().lean(),
    TripRecord.find({
      tripDate: { $gte: fromIso, $lte: toIso },
      ...(shiftIds.length ? { shift: { $in: shiftIds } } : {}),
      ...(routeId ? { route: routeId } : {}),
      ...(busId ? { bus: busId } : {}),
    }).lean(),
    BusTransaction.find({
      isCorrection: false,
      timestamp: { $gte: fromDt.toJSDate(), $lte: toDt.toJSDate() },
      ...(shiftIds.length ? { shift: { $in: shiftIds } } : {}),
      ...(busId ? { bus: busId } : {}),
    })
      .sort({ timestamp: 1 })
      .lean(),
  ]);

  const busById = new Map(buses.map((b) => [String(b._id), b]));
  const routeById = new Map(routes.map((r) => [String(r._id), r]));
  const shiftById = new Map(shifts.map((s) => [String(s._id), s]));

  const trips = [];
  const seenKeys = new Set();

  // 1) Add validated Excel TripRecords
  for (const t of tripDocs) {
    const bus = busById.get(String(t.bus));
    const route = routeById.get(String(t.route));
    const shift = shiftById.get(String(t.shift));

    const vKey = bus?.regNoKey || t.vehicleKey;
    const vType = bus?.vehicleType || t.vehicleType || null;
    const capacity = bus?.capacity ?? t.seatCapacity ?? null;
    const routeDist = route ? route.distanceKm : t.tripKm;
    const missingRoute = !route;

    if (vehicleNoFilter && !vKey.includes(vehicleNoFilter)) continue;
    if (vehicleTypeFilter && String(vType || '').toLowerCase() !== vehicleTypeFilter) continue;

    seenKeys.add(t.dedupKey);
    const dt = DateTime.fromISO(t.tripDate, { zone: tz });
    trips.push({
      id: String(t._id),
      tripDate: t.tripDate,
      dateDisplay: dt.isValid ? dt.toFormat('dd-LL-yyyy') : t.tripDate,
      dayName: dt.isValid ? dt.toFormat('cccc') : '',
      busId: String(t.bus),
      vehicleNo: bus?.regNo || t.vehicleNo,
      vehicleKey: vKey,
      vehicleType: vType,
      seatCapacity: capacity,
      routeId: String(t.route),
      routeName: route?.name || t.routeName || 'Unknown Route',
      tripKm: Number(routeDist) || 0,
      missingRoute,
      shiftId: String(t.shift),
      shiftName: shift?.name || t.shiftName || 'Unknown Shift',
      inTime: t.inTime || '',
      inCount: Number(t.inCount) || 0,
      outTime: t.outTime || '',
      outCount: Number(t.outCount) || 0,
      tripRef: t.tripRef || '',
      source: 'EXCEL_IMPORT',
    });
  }

  // 2) Add live QR scanner BusTransaction pairs (paired IN -> OUT, or standalone IN not yet closed)
  const inById = new Map();
  const pairedInIds = new Set();
  for (const tx of txnDocs) {
    if (tx.type === 'IN') inById.set(String(tx._id), tx);
    if (tx.type === 'OUT' && tx.pairedIn) pairedInIds.add(String(tx.pairedIn));
  }

  for (const tx of txnDocs) {
    if (tx.type === 'OUT' && tx.tripCompleted) {
      const inTx = tx.pairedIn ? inById.get(String(tx.pairedIn)) : null;
      const baseDt = DateTime.fromJSDate(inTx ? inTx.timestamp : tx.timestamp, { zone: tz });
      const tripDate = baseDt.toFormat('yyyy-LL-dd');
      const bus = busById.get(String(tx.bus));
      const effectiveRouteId = String(tx.tripRoute || tx.route || inTx?.route || '');
      const route = routeById.get(effectiveRouteId);
      if (routeId && effectiveRouteId !== routeId) continue;

      const shiftId = String(inTx?.shift || tx.shift || '');
      const shift = shiftById.get(shiftId);
      const vKey = bus?.regNoKey || Bus.normalizeReg(tx.busRegNo);
      const vType = bus?.vehicleType || null;
      const capacity = bus?.capacity ?? null;

      if (vehicleNoFilter && !vKey.includes(vehicleNoFilter)) continue;
      if (vehicleTypeFilter && String(vType || '').toLowerCase() !== vehicleTypeFilter) continue;

      const inTime = inTx ? DateTime.fromJSDate(inTx.timestamp, { zone: tz }).toFormat('HH:mm') : '';
      const outTime = DateTime.fromJSDate(tx.timestamp, { zone: tz }).toFormat('HH:mm');
      const key = TripRecord.buildDedupKey({
        tripDate,
        vehicleKey: vKey,
        shiftId,
        routeId: effectiveRouteId,
        tripRef: '',
        inTime,
        outTime,
      });
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);

      trips.push({
        id: String(tx._id),
        tripDate,
        dateDisplay: baseDt.toFormat('dd-LL-yyyy'),
        dayName: baseDt.toFormat('cccc'),
        busId: String(tx.bus),
        vehicleNo: bus?.regNo || tx.busRegNo,
        vehicleKey: vKey,
        vehicleType: vType,
        seatCapacity: capacity,
        routeId: effectiveRouteId,
        routeName: route?.name || tx.routeName || inTx?.routeName || 'Unassigned',
        tripKm: route ? Number(route.distanceKm) || 0 : 0,
        missingRoute: !route,
        shiftId,
        shiftName: shift?.name || tx.shiftName || inTx?.shiftName || '-',
        inTime,
        inCount: inTx ? Number(inTx.headcount) || 0 : 0,
        outTime,
        outCount: Number(tx.headcount) || 0,
        tripRef: 'QR',
        source: 'GATE_SCAN',
      });
    } else if (tx.type === 'IN' && !pairedInIds.has(String(tx._id))) {
      // Open IN movement (not yet exited) — count IN headcount without double-counting completed trips
      const baseDt = DateTime.fromJSDate(tx.timestamp, { zone: tz });
      const tripDate = baseDt.toFormat('yyyy-LL-dd');
      const bus = busById.get(String(tx.bus));
      const effectiveRouteId = String(tx.route || '');
      const route = routeById.get(effectiveRouteId);
      if (routeId && effectiveRouteId !== routeId) continue;

      const shiftId = String(tx.shift || '');
      const shift = shiftById.get(shiftId);
      const vKey = bus?.regNoKey || Bus.normalizeReg(tx.busRegNo);
      const vType = bus?.vehicleType || null;
      const capacity = bus?.capacity ?? null;

      if (vehicleNoFilter && !vKey.includes(vehicleNoFilter)) continue;
      if (vehicleTypeFilter && String(vType || '').toLowerCase() !== vehicleTypeFilter) continue;

      const inTime = baseDt.toFormat('HH:mm');
      const key = TripRecord.buildDedupKey({ tripDate, vehicleKey: vKey, shiftId, routeId: effectiveRouteId, tripRef: '', inTime, outTime: '' });
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);

      trips.push({
        id: String(tx._id),
        tripDate,
        dateDisplay: baseDt.toFormat('dd-LL-yyyy'),
        dayName: baseDt.toFormat('cccc'),
        busId: String(tx.bus),
        vehicleNo: bus?.regNo || tx.busRegNo,
        vehicleKey: vKey,
        vehicleType: vType,
        seatCapacity: capacity,
        routeId: effectiveRouteId,
        routeName: route?.name || tx.routeName || 'Unassigned',
        tripKm: route ? Number(route.distanceKm) || 0 : 0,
        missingRoute: !route,
        shiftId,
        shiftName: shift?.name || tx.shiftName || '-',
        inTime,
        inCount: Number(tx.headcount) || 0,
        outTime: '',
        outCount: 0,
        tripRef: 'QR-OPEN',
        source: 'GATE_SCAN',
      });
    }
  }

  trips.sort((a, b) =>
    a.tripDate.localeCompare(b.tripDate) ||
    a.vehicleNo.localeCompare(b.vehicleNo) ||
    a.shiftName.localeCompare(b.shiftName) ||
    a.inTime.localeCompare(b.inTime)
  );

  return {
    trips,
    from: fromDt.toFormat('dd-LL-yyyy'),
    to: toDt.toFormat('dd-LL-yyyy'),
    fromIso,
    toIso,
    shiftIds,
    tz,
    shifts,
    routes,
    buses,
  };
}

// =========================================================================
// 1. VEHICLE-WISE VERIFICATION REPORT
// =========================================================================
async function buildVehicleVerificationReport(query, settings) {
  const { trips, from, to, tz } = await loadUnifiedTrips(query, settings);

  // Sum Total KM per vehicle across the selected period
  const totalKmByVehicle = new Map();
  let grandTotalKm = 0;
  let missingRouteCount = 0;

  for (const t of trips) {
    totalKmByVehicle.set(t.vehicleKey, (totalKmByVehicle.get(t.vehicleKey) || 0) + t.tripKm);
    grandTotalKm += t.tripKm;
    if (t.missingRoute) missingRouteCount += 1;
  }

  const rows = trips.map((t, idx) => ({
    sno: idx + 1,
    date: t.dateDisplay,
    vehicleNo: t.vehicleNo,
    totalKm: round2(totalKmByVehicle.get(t.vehicleKey) || 0),
    route: t.missingRoute ? `${t.routeName} (Missing Master)` : t.routeName,
    tripKm: round2(t.tripKm),
    shift: t.shiftName,
    // Extra metadata for UI tooltips / optional display
    vehicleType: t.vehicleType || 'Not Set',
    inTime: t.inTime,
    inCount: t.inCount,
    outTime: t.outTime,
    outCount: t.outCount,
    tripRef: t.tripRef,
    missingRoute: t.missingRoute,
    source: t.source,
  }));

  return {
    type: 'vehicle-verification',
    title: 'Vehicle Verification Report',
    filters: `Period: ${from} to ${to}${query.vehicleNo ? `  |  Vehicle: ${query.vehicleNo}` : ''}${query.vehicleType ? `  |  Type: ${query.vehicleType}` : ''}`,
    columns: [
      { key: 'sno', label: 'S.No' },
      { key: 'date', label: 'Date' },
      { key: 'vehicleNo', label: 'Vehicle No' },
      { key: 'totalKm', label: 'Total KM', align: 'right' },
      { key: 'route', label: 'Route' },
      { key: 'tripKm', label: 'Trip KM', align: 'right' },
      { key: 'shift', label: 'Shift' },
    ],
    rows,
    summary: [
      { label: 'Total Trips', value: rows.length },
      { label: 'Distinct Vehicles', value: totalKmByVehicle.size },
      { label: 'Total KM', value: round2(grandTotalKm) },
      ...(missingRouteCount > 0 ? [{ label: 'Missing/Invalid Route Assignments', value: missingRouteCount }] : []),
    ],
    notes: [
      { label: 'Trip KM', value: 'Sourced automatically from Route Master distance (never from arbitrary uploaded KM).' },
      { label: 'Total KM', value: 'Sum of all valid trips for that vehicle within the selected period.' },
    ],
    generatedAt: fmt(new Date(), tz),
    from,
    to,
  };
}

// =========================================================================
// 2. CONSOLIDATED TRANSPORT MIS REPORT (SECTIONS A, B, C, D)
// =========================================================================
async function buildConsolidatedMisReport(query, settings) {
  const { trips, from, to, tz } = await loadUnifiedTrips(query, settings);

  // Group by date + shift
  const dsMap = new Map();
  const shiftMap = new Map();
  const periodVehicles = new Set();
  const vehiclesWithoutCapacity = new Set();
  let totalKm = 0;

  for (const t of trips) {
    totalKm += t.tripKm;
    periodVehicles.add(t.vehicleKey);
    if (!t.seatCapacity || t.seatCapacity <= 0) vehiclesWithoutCapacity.add(t.vehicleNo);

    const dsKey = `${t.tripDate}|${t.shiftId || t.shiftName}`;
    if (!dsMap.has(dsKey)) {
      dsMap.set(dsKey, {
        tripDate: t.tripDate,
        date: t.dateDisplay,
        day: t.dayName,
        shiftId: t.shiftId,
        shift: t.shiftName,
        vehicles: new Map(), // distinct vehicleKey -> { type, capacity }
        inHeadcount: 0,
        outHeadcount: 0,
        trips: 0,
        km: 0,
      });
    }
    const g = dsMap.get(dsKey);
    // Distinct vehicle per date + shift (never double-count capacity for multiple trips!)
    if (!g.vehicles.has(t.vehicleKey)) {
      g.vehicles.set(t.vehicleKey, { type: classifyVehicleType(t.vehicleType), capacity: t.seatCapacity || 0 });
    }
    g.inHeadcount += t.inCount;
    g.outHeadcount += t.outCount;
    g.trips += 1;
    g.km += t.tripKm;
  }

  const orderedGroups = [...dsMap.values()].sort(
    (a, b) => a.tripDate.localeCompare(b.tripDate) || a.shift.localeCompare(b.shift)
  );

  // Section A: Daily Vehicle Count
  const sectionA = [];
  // Section B: Shift-wise Headcount
  const sectionB = [];
  // Section C: Shift-wise Seat Capacity Utilisation
  const sectionC = [];

  let totalSeatCapacity = 0;
  let totalSeatsUtilised = 0;
  let totalOutHeadcount = 0;
  let overCapacityRows = 0;

  for (const g of orderedGroups) {
    let busCount = 0;
    let miniBusCount = 0;
    let vanCount = 0;
    let otherCount = 0;
    let shiftCapacity = 0;

    for (const v of g.vehicles.values()) {
      if (v.type === 'bus') busCount += 1;
      else if (v.type === 'miniBus') miniBusCount += 1;
      else if (v.type === 'van') vanCount += 1;
      else otherCount += 1;
      shiftCapacity += v.capacity;
    }

    const totalVehicles = g.vehicles.size;
    const seatsUtilised = g.inHeadcount;
    const availableSeats = shiftCapacity - seatsUtilised;
    const utilisationPct = shiftCapacity > 0 ? round1((seatsUtilised / shiftCapacity) * 100) : 0;
    const overCapacity = shiftCapacity > 0 && seatsUtilised > shiftCapacity;
    if (overCapacity) overCapacityRows += 1;

    sectionA.push({
      date: g.date,
      day: g.day,
      shift: g.shift,
      busCount,
      miniBusCount,
      vanCount,
      otherCount,
      totalVehicles,
    });

    sectionB.push({
      date: g.date,
      shift: g.shift,
      inHeadcount: g.inHeadcount,
      outHeadcount: g.outHeadcount,
    });

    sectionC.push({
      date: g.date,
      shift: g.shift,
      totalSeatCapacity: shiftCapacity,
      seatsUtilised,
      availableSeats,
      utilisationPct,
      overCapacity,
    });

    totalSeatCapacity += shiftCapacity;
    totalSeatsUtilised += seatsUtilised;
    totalOutHeadcount += g.outHeadcount;

    // Shift-wise weighted aggregation
    if (!shiftMap.has(g.shift)) {
      shiftMap.set(g.shift, {
        shift: g.shift,
        vehicleSlots: 0,
        totalSeatCapacity: 0,
        totalSeatsUtilised: 0,
        totalOutHeadcount: 0,
        totalTrips: 0,
        totalKm: 0,
      });
    }
    const sm = shiftMap.get(g.shift);
    sm.vehicleSlots += totalVehicles;
    sm.totalSeatCapacity += shiftCapacity;
    sm.totalSeatsUtilised += seatsUtilised;
    sm.totalOutHeadcount += g.outHeadcount;
    sm.totalTrips += g.trips;
    sm.totalKm += g.km;
  }

  // Section D: Final Average Utilisation (STRICTLY weighted capacity formula)
  const overallUtilisationPct = totalSeatCapacity > 0 ? round1((totalSeatsUtilised / totalSeatCapacity) * 100) : 0;
  const shiftWiseAverage = [...shiftMap.values()]
    .sort((a, b) => a.shift.localeCompare(b.shift))
    .map((s) => ({
      shift: s.shift,
      vehicleCount: s.vehicleSlots,
      totalSeatCapacity: s.totalSeatCapacity,
      totalSeatsUtilised: s.totalSeatsUtilised,
      availableSeats: s.totalSeatCapacity - s.totalSeatsUtilised,
      totalOutHeadcount: s.totalOutHeadcount,
      utilisationPct: s.totalSeatCapacity > 0 ? round1((s.totalSeatsUtilised / s.totalSeatCapacity) * 100) : 0,
      overCapacity: s.totalSeatCapacity > 0 && s.totalSeatsUtilised > s.totalSeatCapacity,
      totalKm: round2(s.totalKm),
      totalTrips: s.totalTrips,
    }));

  return {
    type: 'consolidated-mis',
    title: 'Consolidated Transport Report',
    filters: `Period: ${from} to ${to}${query.vehicleType ? `  |  Type: ${query.vehicleType}` : ''}`,
    from,
    to,
    generatedAt: fmt(new Date(), tz),
    sectionA,
    sectionB,
    sectionC,
    sectionD: {
      totalVehicles: periodVehicles.size,
      totalTrips: trips.length,
      totalKm: round2(totalKm),
      totalSeatCapacity,
      totalSeatsUtilised,
      totalOutHeadcount,
      totalAvailableSeats: totalSeatCapacity - totalSeatsUtilised,
      overallUtilisationPct,
      overCapacity: totalSeatCapacity > 0 && totalSeatsUtilised > totalSeatCapacity,
      overCapacityRows,
      vehiclesWithoutCapacity: [...vehiclesWithoutCapacity],
      shiftWiseAverage,
    },
  };
}

module.exports = {
  loadUnifiedTrips,
  buildVehicleVerificationReport,
  buildConsolidatedMisReport,
  classifyVehicleType,
  round1,
  round2,
};
