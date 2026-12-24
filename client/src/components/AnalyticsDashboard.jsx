import React from 'react';
import { useNavigate } from 'react-router-dom';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from 'recharts';
import { Activity, BarChart3, Coins } from 'lucide-react';
import useMediaQuery from '../hooks/useMediaQuery';

const TOP = 10;
const sum = (rows, key) => rows.reduce((total, row) => total + (row[key] || 0), 0);
const percent = (part, total) => (total > 0 ? (part / total) * 100 : 0).toLocaleString('vi-VN', { maximumFractionDigits: 1 });
const fmtMoney = (v) => `${Number(v).toLocaleString('vi-VN')} ₫`;
const fmtAxis = (v) => (v >= 1e6 ? `${(v / 1e6).toLocaleString('vi-VN', { maximumFractionDigits: 1 })}tr` : v.toLocaleString('vi-VN'));
const shortName = (name = '', max = 18) => (name.length > max ? `${name.slice(0, max - 1).trimEnd()}…` : name);

/** Tên khách trên trục dọc, luôn một dòng. */
function NameTick({ x, y, payload, rows, maxChars, onSelect }) {
    const row = rows.find((r) => r.customer_id === payload.value);
    return (
        <text
            x={x}
            y={y}
            dy="0.35em"
            textAnchor="end"
            fontSize={12}
            fill="#475569"
            style={onSelect ? { cursor: 'pointer' } : undefined}
            onClick={row && onSelect ? () => onSelect(row.customer_id) : undefined}
        >
            {shortName(row?.customer_name, maxChars)}
        </text>
    );
}

/** Cột ngang chồng theo khách; mỗi phần tử của bars là một đoạn màu. */
function CustomerBars({ rows, bars, onSelect }) {
    const isWide = useMediaQuery('(min-width: 640px)', true);
    const axisWidth = isWide ? 134 : 92;
    const maxChars = isWide ? 18 : 12;

    return (
        <ResponsiveContainer width="100%" height={rows.length * 30 + 64}>
            <BarChart data={rows} layout="vertical" margin={{ left: 0, right: 16 }} barSize={14}>
                <CartesianGrid stroke="#e8edf3" horizontal={false} />
                <XAxis type="number" tickFormatter={fmtAxis} tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                <YAxis
                    type="category"
                    dataKey="customer_id"
                    width={axisWidth}
                    interval={0}
                    tick={<NameTick rows={rows} maxChars={maxChars} onSelect={onSelect} />}
                    axisLine={false}
                    tickLine={false}
                />
                <Tooltip
                    cursor={{ fill: '#f1f5f9' }}
                    formatter={(value, name) => [fmtMoney(value), name]}
                    labelFormatter={(_, p) => p?.[0]?.payload?.customer_name ?? ''}
                    contentStyle={{ borderRadius: 10, border: '1px solid #e2e8f0', fontSize: 12 }}
                />
                <Legend wrapperStyle={{ fontSize: 12 }} iconType="circle" iconSize={10} formatter={(name) => <span className="text-slate-600">{name}</span>} />
                {bars.map(({ key, name, color }) => (
                    <Bar
                        key={key}
                        isAnimationActive={false}
                        dataKey={key}
                        name={name}
                        fill={color}
                        stackId="s"
                        stroke="#fff"
                        strokeWidth={2}
                        radius={5}
                        cursor={onSelect ? 'pointer' : undefined}
                        onClick={onSelect ? (entry) => entry?.customer_id && onSelect(entry.customer_id) : undefined}
                    />
                ))}
            </BarChart>
        </ResponsiveContainer>
    );
}

export default function AnalyticsDashboard({ report }) {
    const navigate = useNavigate();
    const openCustomer = (customerId) => navigate(`/customers/${customerId}/debt`);
    if (!report?.length) {
        return (
            <div className="reports-chart-empty min-h-[200px] flex-col gap-3 px-4 py-14 text-center">
                <Activity size={40} className="text-slate-300" aria-hidden />
                <p className="text-sm font-medium text-slate-500">Chưa có dữ liệu để phân tích</p>
                <p className="text-xs text-slate-400">Thêm khách hàng và giao dịch để xem biểu đồ.</p>
            </div>
        );
    }

    const totalDebt = sum(report, 'total_debt');
    const totalPaid = sum(report, 'total_collected');
    const debtors = report.filter((r) => r.total_debt > 0).sort((a, b) => b.total_debt - a.total_debt);
    const borrowers = report.filter((r) => r.total_principal > 0).sort((a, b) => b.total_principal - a.total_principal);

    return (
        <div className="grid grid-cols-1 items-start gap-3 lg:grid-cols-2 lg:gap-4">
            <div className="space-y-3 lg:space-y-4">
                <section className="reports-kpis" aria-label="Chỉ số phân tích">
                    <div className="reports-kpi">
                        <span className="reports-kpi__label">Tổng còn nợ</span>
                        <span className="reports-kpi__value text-blue-700">{fmtMoney(totalDebt)}</span>
                    </div>
                    <div className="reports-kpi">
                        <span className="reports-kpi__label">Đã thu</span>
                        <span className="reports-kpi__value text-emerald-700">{fmtMoney(totalPaid)}</span>
                    </div>
                    <div className="reports-kpi" title="Đã thu trên tổng đã thu và còn nợ">
                        <span className="reports-kpi__label">Tỷ lệ thu hồi</span>
                        <span className="reports-kpi__value">{percent(totalPaid, totalPaid + totalDebt)}%</span>
                    </div>
                    <div className="reports-kpi" title="Phần của 3 khách nợ nhiều nhất trong tổng còn nợ">
                        <span className="reports-kpi__label">Top 3 khách chiếm</span>
                        <span className="reports-kpi__value">{percent(sum(debtors.slice(0, 3), 'total_debt'), totalDebt)}% nợ</span>
                    </div>
                </section>
                <div className="reports-chart-card">
                    <h2 className="reports-chart-card__title"><BarChart3 size={16} className="text-blue-600" /> Khách còn nợ nhiều nhất <span className="reports-chart-card__hint">Top {TOP}</span></h2>
                    {debtors.length > 0 ? (
                        <CustomerBars
                            rows={debtors.slice(0, TOP)}
                            bars={[{ key: 'total_debt', name: 'Còn nợ', color: '#2e7def' }, { key: 'total_collected', name: 'Đã thu', color: '#12a67c' }]}
                            onSelect={openCustomer}
                        />
                    ) : <div className="reports-chart-empty h-[200px]">Không còn khách nào đang nợ.</div>}
                </div>
            </div>
                <div className="reports-chart-card">
                    <h2 className="reports-chart-card__title"><Coins size={16} className="text-amber-600" /> Gốc và lãi theo khách <span className="reports-chart-card__hint">Top {TOP} trong năm</span></h2>
                    {borrowers.length > 0 ? (
                        <CustomerBars
                            rows={borrowers.slice(0, TOP)}
                            bars={[{ key: 'total_principal', name: 'Gốc', color: '#4f6bed' }, { key: 'total_interest', name: 'Lãi', color: '#eda100' }]}
                            onSelect={openCustomer}
                        />
                    ) : <div className="reports-chart-empty h-[200px]">Chưa có giao dịch trong năm.</div>}
                </div>
        </div>
    );
}
