import { useCallback, useEffect, useState } from 'react';
import { FileSpreadsheet, FileText, Printer, AlertTriangle, RefreshCw } from 'lucide-react';
import toast from 'react-hot-toast';
import api, { downloadFile, errMsg } from '../api';
import { Empty, Field, TableSkeleton } from './ui';
import { daysAgoStr, todayStr } from '../utils/format';

export function VehicleVerificationPanel({ meta, vehicleTypes, tz }) {
  const [f, setF] = useState({
    from: daysAgoStr(29, tz),
    to: todayStr(tz),
    vehicleNo: '',
    routeId: '',
    shiftId: '',
    vehicleType: '',
  });
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(false);

  const buildParams = useCallback(() => Object.fromEntries(Object.entries(f).filter(([, v]) => v)), [f]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await api.get('/reports/vehicle-verification', { params: buildParams() });
      setReport(r.data);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setLoading(false);
    }
  }, [buildParams]);

  useEffect(() => {
    load();
  }, [load]);

  const exportFile = async (format) => {
    try {
      const fname = `Vehicle_Verification_Report_${f.from}_to_${f.to}.${format}`;
      await downloadFile('/reports/vehicle-verification', { ...buildParams(), format }, fname);
      toast.success(`${format.toUpperCase()} downloaded`);
    } catch (e) {
      toast.error(errMsg(e));
    }
  };

  return (
    <>
      <div className="card" style={{ marginBottom: 18 }}>
        <div className="toolbar" style={{ alignItems: 'flex-end', margin: 0 }}>
          <Field label="From Date">
            <input type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} />
          </Field>
          <Field label="To Date">
            <input type="date" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} />
          </Field>
          <Field label="Vehicle Number">
            <input placeholder="e.g. TS09AB1234" value={f.vehicleNo} onChange={(e) => setF({ ...f, vehicleNo: e.target.value })} />
          </Field>
          <Field label="Route">
            <select value={f.routeId} onChange={(e) => setF({ ...f, routeId: e.target.value })}>
              <option value="">All Routes</option>
              {meta.routes.map((r) => <option key={r._id} value={r._id}>{r.name}</option>)}
            </select>
          </Field>
          <Field label="Shift">
            <select value={f.shiftId} onChange={(e) => setF({ ...f, shiftId: e.target.value })}>
              <option value="">All Shifts</option>
              {meta.shifts.map((s) => <option key={s._id} value={s._id}>{s.name}</option>)}
            </select>
          </Field>
          <Field label="Vehicle Type">
            <select value={f.vehicleType} onChange={(e) => setF({ ...f, vehicleType: e.target.value })}>
              <option value="">All Types</option>
              {vehicleTypes.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </Field>
        </div>
        <div style={{ display: 'flex', gap: 8, marginTop: 14, flexWrap: 'wrap' }}>
          <button className="btn btn-primary" onClick={load}><RefreshCw size={15} /> Apply Filters</button>
          <button className="btn" onClick={() => exportFile('xlsx')}><FileSpreadsheet size={15} /> Download Excel</button>
          <button className="btn" onClick={() => exportFile('pdf')}><FileText size={15} /> Download PDF</button>
          <button className="btn" onClick={() => window.print()}><Printer size={15} /> Print</button>
        </div>
      </div>

      <div className="card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, flexWrap: 'wrap', gap: 10 }}>
          <div>
            <h3 style={{ margin: 0, fontSize: 16 }}>Vehicle Verification Report</h3>
            {report && <div className="muted" style={{ fontSize: 12.5 }}>{report.filters} • Generated: {report.generatedAt}</div>}
          </div>
          {report?.summary && (
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              {report.summary.map((s) => (
                <span key={s.label} style={{ background: 'var(--primary-soft)', color: 'var(--primary)', padding: '5px 12px', borderRadius: 999, fontSize: 12.5, fontWeight: 700 }}>
                  {s.label}: {s.value}
                </span>
              ))}
            </div>
          )}
        </div>

        <div className="table-wrap">
          {loading || !report ? (
            <TableSkeleton cols={7} rows={5} />
          ) : report.rows.length === 0 ? (
            <Empty title="No trip records found for the selected filters" />
          ) : (
            <table className="table">
              <thead>
                <tr>
                  <th>S.No</th>
                  <th>Date</th>
                  <th>Vehicle No</th>
                  <th style={{ textAlign: 'right' }}>Total KM</th>
                  <th>Route</th>
                  <th style={{ textAlign: 'right' }}>Trip KM</th>
                  <th>Shift</th>
                </tr>
              </thead>
              <tbody>
                {report.rows.map((r) => (
                  <tr key={`${r.sno}-${r.vehicleNo}-${r.date}`} style={r.missingRoute ? { background: '#fef2f2' } : undefined}>
                    <td>{r.sno}</td>
                    <td>{r.date}</td>
                    <td><strong>{r.vehicleNo}</strong></td>
                    <td style={{ textAlign: 'right', fontWeight: 700 }}>{r.totalKm}</td>
                    <td>{r.route}</td>
                    <td style={{ textAlign: 'right' }}>{r.tripKm}</td>
                    <td>{r.shift}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </>
  );
}

export function ConsolidatedMisPanel({ meta, vehicleTypes, tz }) {
  const [f, setF] = useState({
    from: daysAgoStr(29, tz),
    to: todayStr(tz),
    vehicleType: '',
    routeId: '',
  });
  const [shiftIds, setShiftIds] = useState([]);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);

  const toggleShift = (id) => {
    setShiftIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const buildParams = useCallback(() => {
    const p = { ...f };
    if (shiftIds.length > 0) p.shiftIds = shiftIds.join(',');
    return Object.fromEntries(Object.entries(p).filter(([, v]) => v));
  }, [f, shiftIds]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await api.get('/reports/consolidated-mis', { params: buildParams() });
      setData(r.data);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setLoading(false);
    }
  }, [buildParams]);

  useEffect(() => {
    load();
  }, [load]);

  const downloadExcel = async () => {
    try {
      const fname = `Consolidated_Transport_MIS_${f.from}_to_${f.to}.xlsx`;
      await downloadFile('/reports/export/consolidated-excel', buildParams(), fname);
      toast.success('Consolidated Excel workbook downloaded');
    } catch (e) {
      toast.error(errMsg(e));
    }
  };

  const d = data?.sectionD;

  return (
    <>
      <div className="card" style={{ marginBottom: 18 }}>
        <div className="toolbar" style={{ alignItems: 'flex-end', margin: 0 }}>
          <Field label="From Date">
            <input type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} />
          </Field>
          <Field label="To Date">
            <input type="date" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} />
          </Field>
          <Field label="Vehicle Type">
            <select value={f.vehicleType} onChange={(e) => setF({ ...f, vehicleType: e.target.value })}>
              <option value="">All Types</option>
              {vehicleTypes.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </Field>
          <Field label="Route">
            <select value={f.routeId} onChange={(e) => setF({ ...f, routeId: e.target.value })}>
              <option value="">All Routes</option>
              {meta.routes.map((r) => <option key={r._id} value={r._id}>{r.name}</option>)}
            </select>
          </Field>
        </div>

        {/* Multi-Select Shifts */}
        <div style={{ marginTop: 12 }}>
          <div className="muted" style={{ fontSize: 12, fontWeight: 600, marginBottom: 6 }}>
            Shifts (leave all unchecked to include all shifts)
          </div>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            {meta.shifts.map((s) => (
              <label key={s._id} className="check" style={{ margin: 0, background: 'var(--bg-subtle)', padding: '5px 10px', borderRadius: 8 }}>
                <input type="checkbox" checked={shiftIds.includes(s._id)} onChange={() => toggleShift(s._id)} />
                <span style={{ fontSize: 13 }}>{s.name}</span>
              </label>
            ))}
          </div>
        </div>

        <div style={{ display: 'flex', gap: 8, marginTop: 14, flexWrap: 'wrap' }}>
          <button className="btn btn-primary" onClick={load}><RefreshCw size={15} /> Refresh Report</button>
          <button className="btn" onClick={downloadExcel}><FileSpreadsheet size={15} /> Download Consolidated Excel</button>
          <button className="btn" onClick={() => window.print()}><Printer size={15} /> Print</button>
        </div>
      </div>

      {loading || !data ? (
        <div className="card"><TableSkeleton cols={7} rows={6} /></div>
      ) : (
        <>
          {d.overCapacity && (
            <div style={{ background: '#fef2f2', border: '1px solid #fecaca', color: '#991b1b', padding: '12px 16px', borderRadius: 12, marginBottom: 16, display: 'flex', alignItems: 'center', gap: 10, fontWeight: 600 }}>
              <AlertTriangle size={18} />
              <span>Over-Capacity Alert: {d.overCapacityRows} shift entry(ies) exceed assigned seat capacity.</span>
            </div>
          )}

          {/* SECTION A: DAILY VEHICLE COUNT */}
          <div className="card" style={{ marginBottom: 18 }}>
            <h3 style={{ margin: '0 0 12px', fontSize: 15.5 }}>Section A — Daily Vehicle Count (Distinct Vehicles)</h3>
            <div className="table-wrap">
              {data.sectionA.length === 0 ? <Empty title="No records found" /> : (
                <table className="table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Day</th>
                      <th>Shift</th>
                      <th style={{ textAlign: 'right' }}>Bus Count</th>
                      <th style={{ textAlign: 'right' }}>Mini Bus Count</th>
                      <th style={{ textAlign: 'right' }}>Van Count</th>
                      <th style={{ textAlign: 'right' }}>Other</th>
                      <th style={{ textAlign: 'right' }}>Total Vehicles</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.sectionA.map((r, i) => (
                      <tr key={i}>
                        <td>{r.date}</td>
                        <td>{r.day}</td>
                        <td>{r.shift}</td>
                        <td style={{ textAlign: 'right' }}>{r.busCount}</td>
                        <td style={{ textAlign: 'right' }}>{r.miniBusCount}</td>
                        <td style={{ textAlign: 'right' }}>{r.vanCount}</td>
                        <td style={{ textAlign: 'right' }}>{r.otherCount}</td>
                        <td style={{ textAlign: 'right', fontWeight: 700 }}>{r.totalVehicles}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>

          {/* SECTION B: SHIFT-WISE HEADCOUNT */}
          <div className="card" style={{ marginBottom: 18 }}>
            <h3 style={{ margin: '0 0 12px', fontSize: 15.5 }}>Section B — Shift-wise Headcount (IN & OUT Separate)</h3>
            <div className="table-wrap">
              {data.sectionB.length === 0 ? <Empty title="No records found" /> : (
                <table className="table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Shift</th>
                      <th style={{ textAlign: 'right' }}>IN Headcount</th>
                      <th style={{ textAlign: 'right' }}>OUT Headcount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.sectionB.map((r, i) => (
                      <tr key={i}>
                        <td>{r.date}</td>
                        <td>{r.shift}</td>
                        <td style={{ textAlign: 'right', fontWeight: 600, color: '#166534' }}>{r.inHeadcount}</td>
                        <td style={{ textAlign: 'right', fontWeight: 600, color: '#1d4ed8' }}>{r.outHeadcount}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>

          {/* SECTION C: SEAT CAPACITY UTILISATION */}
          <div className="card" style={{ marginBottom: 18 }}>
            <h3 style={{ margin: '0 0 12px', fontSize: 15.5 }}>Section C — Shift-wise Seat Capacity Utilisation</h3>
            <div className="table-wrap">
              {data.sectionC.length === 0 ? <Empty title="No records found" /> : (
                <table className="table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Shift</th>
                      <th style={{ textAlign: 'right' }}>Total Seat Capacity</th>
                      <th style={{ textAlign: 'right' }}>Seats Utilised (IN)</th>
                      <th style={{ textAlign: 'right' }}>Available Seats</th>
                      <th style={{ textAlign: 'right' }}>Utilisation %</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.sectionC.map((r, i) => (
                      <tr key={i} style={r.overCapacity ? { background: '#fef2f2' } : undefined}>
                        <td>{r.date}</td>
                        <td>{r.shift}</td>
                        <td style={{ textAlign: 'right' }}>{r.totalSeatCapacity}</td>
                        <td style={{ textAlign: 'right' }}>{r.seatsUtilised}</td>
                        <td style={{ textAlign: 'right', color: r.availableSeats < 0 ? '#dc2626' : undefined, fontWeight: r.availableSeats < 0 ? 700 : 400 }}>{r.availableSeats}</td>
                        <td style={{ textAlign: 'right', fontWeight: 700, color: r.overCapacity ? '#dc2626' : '#5b21b6' }}>
                          {r.totalSeatCapacity > 0 ? `${r.utilisationPct}%` : 'N/A'}
                          {r.overCapacity && <span style={{ marginLeft: 6, fontSize: 11 }}>⚠ OVER</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>

          {/* SECTION D: FINAL WEIGHTED AVERAGE UTILISATION */}
          <div className="card">
            <h3 style={{ margin: '0 0 14px', fontSize: 15.5 }}>Section D — Overall Weighted Utilisation & Shift-wise Average</h3>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 12, marginBottom: 18 }}>
              <div className="card" style={{ padding: 14, background: '#f8fafc', boxShadow: 'none' }}>
                <div className="muted" style={{ fontSize: 12 }}>Total Vehicles</div>
                <div style={{ fontSize: 22, fontWeight: 800 }}>{d.totalVehicles}</div>
              </div>
              <div className="card" style={{ padding: 14, background: '#f8fafc', boxShadow: 'none' }}>
                <div className="muted" style={{ fontSize: 12 }}>Total Seat Capacity</div>
                <div style={{ fontSize: 22, fontWeight: 800 }}>{d.totalSeatCapacity}</div>
              </div>
              <div className="card" style={{ padding: 14, background: '#f8fafc', boxShadow: 'none' }}>
                <div className="muted" style={{ fontSize: 12 }}>Total Seats Utilised (IN)</div>
                <div style={{ fontSize: 22, fontWeight: 800 }}>{d.totalSeatsUtilised}</div>
              </div>
              <div className="card" style={{ padding: 14, background: '#f8fafc', boxShadow: 'none' }}>
                <div className="muted" style={{ fontSize: 12 }}>Total Available Seats</div>
                <div style={{ fontSize: 22, fontWeight: 800, color: d.totalAvailableSeats < 0 ? '#dc2626' : undefined }}>{d.totalAvailableSeats}</div>
              </div>
              <div className="card" style={{ padding: 14, background: d.overCapacity ? '#fef2f2' : '#f5f3ff', border: `1px solid ${d.overCapacity ? '#fecaca' : '#ddd6fe'}`, boxShadow: 'none' }}>
                <div style={{ fontSize: 12, color: d.overCapacity ? '#991b1b' : '#5b21b6' }}>Overall Weighted Utilisation</div>
                <div style={{ fontSize: 22, fontWeight: 900, color: d.overCapacity ? '#dc2626' : '#5b21b6' }}>{d.overallUtilisationPct}%</div>
              </div>
            </div>

            {d.shiftWiseAverage.length > 0 && (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Shift</th>
                      <th style={{ textAlign: 'right' }}>Vehicle Slots</th>
                      <th style={{ textAlign: 'right' }}>Seat Capacity</th>
                      <th style={{ textAlign: 'right' }}>Seats Utilised</th>
                      <th style={{ textAlign: 'right' }}>Available Seats</th>
                      <th style={{ textAlign: 'right' }}>Weighted Utilisation %</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.shiftWiseAverage.map((sr) => (
                      <tr key={sr.shift}>
                        <td><strong>{sr.shift}</strong></td>
                        <td style={{ textAlign: 'right' }}>{sr.vehicleCount}</td>
                        <td style={{ textAlign: 'right' }}>{sr.totalSeatCapacity}</td>
                        <td style={{ textAlign: 'right' }}>{sr.totalSeatsUtilised}</td>
                        <td style={{ textAlign: 'right', color: sr.availableSeats < 0 ? '#dc2626' : undefined }}>{sr.availableSeats}</td>
                        <td style={{ textAlign: 'right', fontWeight: 700, color: sr.overCapacity ? '#dc2626' : '#5b21b6' }}>
                          {sr.totalSeatCapacity > 0 ? `${sr.utilisationPct}%` : 'N/A'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </>
  );
}
