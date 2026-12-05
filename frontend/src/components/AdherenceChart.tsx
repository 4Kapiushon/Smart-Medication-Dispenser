import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { Adherence } from '../api/types';
import { t, type MessageKey } from '../i18n';
import { formatShortDay } from '../lib/time';

// Validated with the dataviz palette checker (CVD separation >= 17 between neighbours).
// The amber is below 3:1 against white, so the legend and the table below are always available.
const SERIES: { key: 'onTime' | 'late' | 'missed' | 'error'; label: MessageKey; color: string }[] = [
  { key: 'onTime', label: 'patient.chartOnTime', color: '#0b7a2a' },
  { key: 'late', label: 'patient.chartLate', color: '#e3a008' },
  { key: 'missed', label: 'patient.chartMissed', color: '#c62828' },
  { key: 'error', label: 'patient.chartError', color: '#5b6fb0' },
];

export function AdherenceChart({ data }: { data: Adherence }) {
  const rows = data.byDay.map((d) => ({ ...d, label: formatShortDay(d.date) }));
  return (
    <figure>
      <figcaption className="mb-2 text-lg font-semibold">{t('patient.chartLabel')}</figcaption>
      <div className="h-72 w-full" aria-hidden="true">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: -16 }} barCategoryGap="20%">
            <CartesianGrid vertical={false} stroke="#e7e7e7" />
            <XAxis
              dataKey="label"
              tick={{ fill: '#111827', fontSize: 14 }}
              stroke="#c2c2c2"
              interval="preserveStartEnd"
              minTickGap={8}
            />
            <YAxis allowDecimals={false} tick={{ fill: '#111827', fontSize: 14 }} stroke="#c2c2c2" />
            <Tooltip
              cursor={{ fill: 'rgba(30,58,138,0.08)' }}
              contentStyle={{ fontSize: 16, border: '2px solid #111827', borderRadius: 8 }}
            />
            {/* legend text stays dark; the coloured square carries the identity */}
            <Legend
              iconType="square"
              iconSize={14}
              wrapperStyle={{ fontSize: 16 }}
              formatter={(value: string) => <span style={{ color: '#111827' }}>{value}</span>}
            />
            {SERIES.map((s, i) => (
              <Bar
                key={s.key}
                dataKey={s.key}
                name={t(s.label)}
                stackId="doses"
                fill={s.color}
                stroke="#ffffff"
                strokeWidth={2}
                radius={i === SERIES.length - 1 ? [4, 4, 0, 0] : 0}
                isAnimationActive={false}
              />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
      <details className="mt-3 text-lg">
        <summary className="cursor-pointer font-semibold text-blue-900 underline">
          {t('patient.showTable')}
        </summary>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b-2 border-gray-800">
                <th scope="col" className="p-2">{t('history.date')}</th>
                {SERIES.map((s) => (
                  <th key={s.key} scope="col" className="p-2">
                    {t(s.label)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.date} className="border-b border-gray-300">
                  <th scope="row" className="p-2 font-normal">{r.label}</th>
                  {SERIES.map((s) => (
                    <td key={s.key} className="p-2 tabular-nums">
                      {r[s.key]}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}
