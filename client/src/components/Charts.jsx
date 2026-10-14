import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { CATEGORY_COLORS, compactNumber, money, shortDate, weekday } from '../lib/format.js';

const GRID = '#e2e8f0';
const AXIS = { fontSize: 12, fill: '#64748b' };

function Empty({ children }) {
  return <p className="flex h-full items-center justify-center text-sm text-slate-400">{children}</p>;
}

// Cumulative spend through the month vs. the "budget pace" line.
export function MonthTrendChart({ series, currency }) {
  const hasData = series.some((d) => d.cumSpent > 0);
  return (
    <div className="card">
      <h3 className="mb-1 font-semibold">Month trend</h3>
      <p className="mb-3 text-xs text-slate-500">Cumulative spending vs. the pace that keeps your savings goal</p>
      <div className="h-56 sm:h-64">
        {!hasData ? (
          <Empty>No spending yet this month</Empty>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={series} margin={{ top: 5, right: 8, bottom: 0, left: 0 }}>
              <CartesianGrid stroke={GRID} vertical={false} />
              <XAxis dataKey="day" tick={AXIS} tickLine={false} axisLine={false} interval="preserveStartEnd" />
              <YAxis tick={AXIS} tickLine={false} axisLine={false} width={40} tickFormatter={compactNumber} />
              <Tooltip
                formatter={(v, name) => [money(v, currency), name]}
                labelFormatter={(day) => `Day ${day}`}
              />
              <Line
                name="Budget pace"
                dataKey="cumBudget"
                stroke="#94a3b8"
                strokeDasharray="5 4"
                dot={false}
                strokeWidth={2}
              />
              <Line
                name="Spent"
                dataKey="cumSpent"
                stroke="#4f46e5"
                dot={false}
                strokeWidth={2.5}
                connectNulls={false}
              />
            </LineChart>
          </ResponsiveContainer>
        )}
      </div>
    </div>
  );
}

// Last 7 days of spending with the daily budget as a reference line.
export function WeekChart({ week, dailyBudget, currency }) {
  const data = week.map((d) => ({ ...d, label: weekday(d.date) }));
  const hasData = data.some((d) => d.spent > 0);
  return (
    <div className="card">
      <h3 className="mb-1 font-semibold">Last 7 days</h3>
      <p className="mb-3 text-xs text-slate-500">Daily spending against your daily budget</p>
      <div className="h-56 sm:h-64">
        {!hasData ? (
          <Empty>No spending in the last 7 days</Empty>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 5, right: 8, bottom: 0, left: 0 }}>
              <CartesianGrid stroke={GRID} vertical={false} />
              <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={false} />
              <YAxis tick={AXIS} tickLine={false} axisLine={false} width={40} tickFormatter={compactNumber} />
              <Tooltip
                formatter={(v) => [money(v, currency), 'Spent']}
                labelFormatter={(_, payload) => (payload?.[0] ? shortDate(payload[0].payload.date) : '')}
                cursor={{ fill: '#f1f5f9' }}
              />
              {dailyBudget > 0 && (
                <ReferenceLine y={dailyBudget} stroke="#94a3b8" strokeDasharray="5 4" />
              )}
              <Bar dataKey="spent" radius={[6, 6, 0, 0]}>
                {data.map((d) => (
                  <Cell key={d.date} fill={dailyBudget > 0 && d.spent > dailyBudget ? '#f43f5e' : '#4f46e5'} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        )}
      </div>
      {dailyBudget > 0 && hasData && (
        <p className="mt-2 text-xs text-slate-500">
          Dashed line = daily budget ({money(dailyBudget, currency)}). Red bars went over it.
        </p>
      )}
    </div>
  );
}

export function CategoryChart({ categories, currency }) {
  return (
    <div className="card">
      <h3 className="mb-1 font-semibold">Spending by category</h3>
      <p className="mb-3 text-xs text-slate-500">Where this month's money went</p>
      {categories.length === 0 ? (
        <div className="h-48">
          <Empty>No expenses this month</Empty>
        </div>
      ) : (
        <div className="flex flex-col items-center gap-4 sm:flex-row">
          <div className="mx-auto h-44 w-44 shrink-0 sm:mx-0 sm:h-48 sm:w-48">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={categories}
                  dataKey="amount"
                  nameKey="category"
                  innerRadius={48}
                  outerRadius={78}
                  paddingAngle={2}
                  stroke="none"
                >
                  {categories.map((c) => (
                    <Cell key={c.category} fill={CATEGORY_COLORS[c.category] ?? '#64748b'} />
                  ))}
                </Pie>
                <Tooltip formatter={(v, name) => [money(v, currency), name]} />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <ul className="w-full space-y-2 text-sm">
            {categories.map((c) => (
              <li key={c.category} className="flex items-center justify-between gap-3">
                <span className="flex items-center gap-2">
                  <span
                    className="h-2.5 w-2.5 rounded-full"
                    style={{ backgroundColor: CATEGORY_COLORS[c.category] ?? '#64748b' }}
                  />
                  {c.category}
                </span>
                <span className="text-slate-600">
                  {money(c.amount, currency)} <span className="text-slate-400">· {Math.round(c.share * 100)}%</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
