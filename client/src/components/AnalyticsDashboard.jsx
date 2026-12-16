import React from 'react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from 'recharts';
import { Activity, BarChart3, Coins, DollarSign, Users } from 'lucide-react';

const TOP = 10;
const sum = (rows, key) => rows.reduce((total, row) => total + (row[key] || 0), 0);
const percent = (part, total) => (total > 0 ? (part / total) * 100 : 0).toLocaleString('vi-VN', { maximumFractionDigits: 1 });
const fmtMoney = (v) => `${Number(v).toLocaleString('vi-VN')} đ`;
const fmtAxis = (v) => (v >= 1e6 ? `${(v / 1e6).toLocaleString('vi-VN', { maximumFractionDigits: 1 })}tr` : v.toLocaleString('vi-VN'));
const shortName = (name = '') => (name.length > 18 ? `${name.slice(0, 17).trimEnd()}…` : name);

/** Tên khách trên trục dọc, luôn một dòng. */
function NameTick({ x, y, payload, rows }) {
    return (
        <text x={x} y={y} dy="0.35em" textAnchor="end" fontSize={12} fill="#475569">
            {shortName(rows.find((r) => r.customer_id === payload.value)?.customer_name)}
        </text>
    );
}

/** Cột ngang chồng theo khách; mỗi phần tử của bars là một đoạn màu. */
function CustomerBars({ rows, bars }) {
    return (
        <ResponsiveContainer width="100%" height={rows.length * 34 + 80}>
            <BarChart data={rows} layout="vertical" margin={{ left: 0, right: 16 }} barSize={18}>
                <CartesianGrid stroke="#e8edf3" horizontal={false} />
                <XAxis type="number" tickFormatter={fmtAxis} tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                <YAxis type="category" dataKey="customer_id" width={134} interval={0} tick={<NameTick rows={rows} />} axisLine={false} tickLine={false} />
                <Tooltip
                    cursor={{ fill: '#f1f5f9' }}
                    formatter={(value, name) => [fmtMoney(value), name]}
                    labelFormatter={(_, p) => p?.[0]?.payload?.customer_name ?? ''}
                    contentStyle={{ borderRadius: 10, border: '1px solid #e2e8f0', fontSize: 12 }}
                />
                <Legend wrapperStyle={{ fontSize: 12 }} iconType="circle" iconSize={10} formatter={(name) => <span className="text-slate-600">{name}</span>} />
                {bars.map(({ key, name, color }) => (
                    <Bar key={key} isAnimationActive={false} dataKey={key} name={name} fill={color} stackId="s" stroke="#fff" strokeWidth={2} radius={5} />
                ))}
            </BarChart>
        </ResponsiveContainer>
    );
}

export default function AnalyticsDashboard({ report }) {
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
        <div className="space-y-4 lg:space-y-6">
            <section className="grid grid-cols-2 gap-2.5 sm:gap-4" aria-label="Chỉ số phân tích">
                <div className="reports-page__kpi-card">
                    <div className="reports-page__kpi-icon reports-page__kpi-icon--collected" aria-hidden><DollarSign size={20} /></div>
                    <p className="reports-page__kpi-label mt-2">Tỷ lệ thu hồi</p>
                    <p className="reports-page__kpi-value mt-1 text-emerald-950">{percent(totalPaid, totalPaid + totalDebt)}%</p>
                    <p className="reports-page__kpi-foot">Đã thu trên tổng đã thu và còn nợ.</p>
                </div>
                <div className="reports-page__kpi-card">
                    <div className="reports-page__kpi-icon reports-page__kpi-icon--principal" aria-hidden><Users size={20} /></div>
                    <p className="reports-page__kpi-label mt-2">Nợ của top 3 khách</p>
                    <p className="reports-page__kpi-value mt-1">{percent(sum(debtors.slice(0, 3), 'total_debt'), totalDebt)}%</p>
                    <p className="reports-page__kpi-foot">Phần của 3 khách nợ nhiều nhất trong tổng còn nợ.</p>
                </div>
            </section>

            <section className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2" aria-label="Biểu đồ phân tích">
                <div className="reports-chart-card">
                    <h2 className="reports-chart-card__title"><BarChart3 size={16} className="text-blue-600" /> Khách còn nợ nhiều nhất</h2>
                    <p className="reports-chart-card__desc">{`Tối đa ${TOP} khách, kèm số đã thu của từng người.`}</p>
                    {debtors.length > 0 ? (
                        <CustomerBars
                            rows={debtors.slice(0, TOP)}
                            bars={[{ key: 'total_debt', name: 'Còn nợ', color: '#2e7def' }, { key: 'total_collected', name: 'Đã thu', color: '#12a67c' }]}
                        />
                    ) : <div className="reports-chart-empty h-[200px]">Không còn khách nào đang nợ.</div>}
                </div>
                <div className="reports-chart-card">
                    <h2 className="reports-chart-card__title"><Coins size={16} className="text-amber-600" /> Gốc và lãi theo khách</h2>
                    <p className="reports-chart-card__desc">{`Tối đa ${TOP} khách vay gốc nhiều nhất trong năm, gồm cả khoản đã trả.`}</p>
                    {borrowers.length > 0 ? (
                        <CustomerBars
                            rows={borrowers.slice(0, TOP)}
                            bars={[{ key: 'total_principal', name: 'Gốc', color: '#4f6bed' }, { key: 'total_interest', name: 'Lãi', color: '#eda100' }]}
                        />
                    ) : <div className="reports-chart-empty h-[200px]">Chưa có giao dịch trong năm.</div>}
                </div>
            </section>
        </div>
    );
}
