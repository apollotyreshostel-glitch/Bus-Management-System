import { useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AlertTriangle } from 'lucide-react';
import api from '../api';
import { num } from '../utils/format';

const COLORS = ['#7C3AED', '#2563EB', '#10B981', '#F59E0B', '#EC4899', '#6366F1'];

function MisChartCard({ title, empty, children }) {
  return (
    <div className="card" style={{ padding: '18px 20px' }}>
      <h3 style={{ margin: '0 0 12px', fontSize: 14.5, fontWeight: 700 }}>{title}</h3>
      {empty ? (
        <div style={{ height: 220, display: 'grid', placeItems: 'center', color: 'var(--text-light)', fontSize: 13 }}>
          No transport records in this period
        </div>
      ) : (
        <div style={{ width: '100%', height: 230 }}>
          <ResponsiveContainer width="100%" height="100%">
            {children}
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}

export default function MisDashboardSection() {
  const [mis, setMis] = useState(null);

  useEffect(() => {
    api.get('/dashboard/mis')
      .then((r) => setMis(r.data))
      .catch(() => {});
  }, []);

  if (!mis) return null;
  const { kpis, charts } = mis;
  const pct = Math.min(100, Math.max(0, kpis.avgUtilisationPct || 0));

  const cards = [
    { label: 'Total Vehicles', value: num(kpis.totalVehicles) },
    { label: 'Total Trips', value: num(kpis.totalTrips) },
    { label: 'Total KM', value: num(kpis.totalKm) },
    { label: 'Total IN Headcount', value: num(kpis.totalInHeadcount) },
    { label: 'Total OUT Headcount', value: num(kpis.totalOutHeadcount) },
    { label: 'Total Seat Capacity', value: num(kpis.totalSeatCapacity) },
    { label: 'Seats Utilised', value: num(kpis.seatsUtilised) },
    { label: 'Average Utilisation %', value: `${kpis.avgUtilisationPct}%`, danger: kpis.isOverCapacity },
  ];

  return (
    <div style={{ marginBottom: 22 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, flexWrap: 'wrap', gap: 8 }}>
        <h3 style={{ margin: 0, fontSize: 15.5, fontWeight: 700 }}>
          Transport MIS Summary <span className="muted" style={{ fontWeight: 400, fontSize: 12.5 }}>({mis.from} to {mis.to})</span>
        </h3>
        {kpis.isOverCapacity && (
          <span style={{ color: '#dc2626', fontSize: 12.5, fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <AlertTriangle size={15} /> Over Capacity
          </span>
        )}
      </div>

      {/* 8 MIS KPI CARDS */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: 12, marginBottom: 16 }}>
        {cards.map((c) => (
          <div
            key={c.label}
            className="card"
            style={{
              padding: '14px 16px',
              background: c.danger ? '#fef2f2' : undefined,
              border: c.danger ? '1px solid #fecaca' : undefined,
            }}
          >
            <div className="muted" style={{ fontSize: 12, fontWeight: 600 }}>{c.label}</div>
            <div style={{ fontSize: 22, fontWeight: 800, marginTop: 4, color: c.danger ? '#dc2626' : 'var(--text-dark)' }}>
              {c.value}
            </div>
          </div>
        ))}
      </div>

      {/* 6 REQUIRED CHARTS */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(330px, 1fr))', gap: 14 }}>
        <MisChartCard title="Daily Vehicle Count" empty={!charts.dailyVehicleCount.length}>
          <BarChart data={charts.dailyVehicleCount}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
            <XAxis dataKey="date" fontSize={11} />
            <YAxis allowDecimals={false} fontSize={11} />
            <Tooltip />
            <Bar dataKey="vehicles" name="Vehicles" fill="#7C3AED" radius={[4, 4, 0, 0]} />
          </BarChart>
        </MisChartCard>

        <MisChartCard title="Shift-wise Vehicle Count" empty={!charts.shiftStackedDaily.length || !charts.shiftNames.length}>
          <BarChart data={charts.shiftStackedDaily}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
            <XAxis dataKey="date" fontSize={11} />
            <YAxis allowDecimals={false} fontSize={11} />
            <Tooltip />
            <Legend />
            {charts.shiftNames.map((sn, i) => (
              <Bar key={sn} dataKey={sn} stackId="shifts" fill={COLORS[i % COLORS.length]} />
            ))}
          </BarChart>
        </MisChartCard>

        <MisChartCard title="Vehicle Type Distribution" empty={!charts.vehicleTypeDistribution.length}>
          <PieChart>
            <Pie data={charts.vehicleTypeDistribution} dataKey="value" nameKey="name" innerRadius={52} outerRadius={84} paddingAngle={2}>
              {charts.vehicleTypeDistribution.map((entry, idx) => (
                <Cell key={entry.name} fill={COLORS[idx % COLORS.length]} />
              ))}
            </Pie>
            <Tooltip />
            <Legend />
          </PieChart>
        </MisChartCard>

        <MisChartCard title="Shift-wise Headcount (IN vs OUT)" empty={!charts.shiftHeadcount.length}>
          <BarChart data={charts.shiftHeadcount}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
            <XAxis dataKey="shift" fontSize={11} />
            <YAxis allowDecimals={false} fontSize={11} />
            <Tooltip />
            <Legend />
            <Bar dataKey="IN" name="IN Headcount" fill="#10B981" radius={[4, 4, 0, 0]} />
            <Bar dataKey="OUT" name="OUT Headcount" fill="#2563EB" radius={[4, 4, 0, 0]} />
          </BarChart>
        </MisChartCard>

        <div className="card" style={{ padding: '18px 20px', display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
          <h3 style={{ margin: '0 0 10px', fontSize: 14.5, fontWeight: 700 }}>Seat Utilisation</h3>
          <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', flex: 1 }}>
            <div style={{ position: 'relative', width: 150, height: 150, display: 'grid', placeItems: 'center' }}>
              <svg width="150" height="150" viewBox="0 0 100 100">
                <circle cx="50" cy="50" r="40" fill="transparent" stroke="#E2E8F0" strokeWidth="10" />
                <circle
                  cx="50"
                  cy="50"
                  r="40"
                  fill="transparent"
                  stroke={kpis.isOverCapacity ? '#EF4444' : '#7C3AED'}
                  strokeWidth="10"
                  strokeDasharray={`${2 * Math.PI * 40}`}
                  strokeDashoffset={`${2 * Math.PI * 40 * (1 - pct / 100)}`}
                  strokeLinecap="round"
                  transform="rotate(-90 50 50)"
                />
              </svg>
              <div style={{ position: 'absolute', textAlign: 'center' }}>
                <div style={{ fontSize: 22, fontWeight: 900, color: kpis.isOverCapacity ? '#dc2626' : 'var(--text-dark)' }}>
                  {kpis.avgUtilisationPct}%
                </div>
                <div className="muted" style={{ fontSize: 11 }}>Weighted</div>
              </div>
            </div>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, paddingTop: 10, borderTop: '1px solid var(--border)' }}>
            <span>Utilised: <strong>{num(kpis.seatsUtilised)}</strong></span>
            <span>Capacity: <strong>{num(kpis.totalSeatCapacity)}</strong></span>
          </div>
        </div>

        <MisChartCard title="Daily KM Trend" empty={!charts.dailyKmTrend.length}>
          <LineChart data={charts.dailyKmTrend}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
            <XAxis dataKey="date" fontSize={11} />
            <YAxis fontSize={11} />
            <Tooltip />
            <Line type="monotone" dataKey="km" name="Total KM" stroke="#2563EB" strokeWidth={2.5} dot={{ r: 3 }} />
          </LineChart>
        </MisChartCard>
      </div>
    </div>
  );
}
