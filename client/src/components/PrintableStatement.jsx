import { clsx } from 'clsx';
import { formatDate, toDisplayDate } from '../utils/dateUtils';
import { txBalance } from '../utils/txBalance';

const money = (n) => (Number(n) || 0).toLocaleString('vi-VN');
const cell = 'border border-black px-2 py-1 align-top';

/** Các dòng của một giao dịch trên phiếu in; khoản đã có lần trả thì kèm các dòng diễn giải. */
export function TransactionRows({ tx }) {
    const balance = txBalance(tx);
    const months = balance.months_since ?? tx.interest_calculation?.months;
    const rows = balance.steps?.length ? balance.steps : [{ ...balance, date: formatDate(tx.transaction_date), months }];

    return rows.map((row, i) => (
        <tr
            key={i}
            className={clsx('break-inside-avoid border border-black', row.kind === 'paid' && 'bg-emerald-50')}
            style={tx.status === 'PAID' ? { backgroundColor: '#f9fc88' } : undefined}
        >
            <td className={clsx(cell, 'text-center')}>{row.date}</td>
            <td className={clsx(cell, 'whitespace-pre-wrap text-left')}>{[i === 0 && tx.content, row.label].filter(Boolean).join('\n')}</td>
            <td className={clsx(cell, 'text-right')}>{money(row.principal)}</td>
            <td className={clsx(cell, 'text-center')}>{row.months != null && tx.interest_rate_snapshot}</td>
            <td className={clsx(cell, 'text-center')}>{row.months?.toFixed(1)}</td>
            <td className={clsx(cell, 'text-right')}>{money(row.interest)}</td>
            <td className={clsx(cell, 'text-right', i === rows.length - 1 && 'font-bold')}>{money(row.total)}</td>
        </tr>
    ));
}

/** Bảng các lần khách trả một phần ở đầu phiếu in; payments xếp từ mới tới cũ như API trả về. */
export function PaymentsTable({ payments = [] }) {
    const rows = payments.filter((p) => !p.voided_at).reverse();
    if (!rows.length) return null;
    const sum = (key) => rows.reduce((total, p) => total + p[key], 0);

    return (
        <div className="mb-6 break-inside-avoid">
            <h3 className="mb-2 text-sm font-bold">Các lần khách trả một phần</h3>
            <table className="w-full border-collapse text-sm">
                <thead>
                    <tr className="bg-slate-100">
                        <th className={clsx(cell, 'w-12 text-center')}>Lần</th>
                        <th className={clsx(cell, 'text-center')}>Ngày trả</th>
                        <th className={clsx(cell, 'text-right')}>Số tiền</th>
                        <th className={clsx(cell, 'text-right')}>Trừ vào lãi</th>
                        <th className={clsx(cell, 'text-right')}>Trừ vào gốc</th>
                        <th className={clsx(cell, 'text-right')}>Còn nợ sau khi trả</th>
                    </tr>
                </thead>
                <tbody>
                    {rows.map((p, i) => (
                        <tr key={p._id}>
                            <td className={clsx(cell, 'text-center')}>{i + 1}</td>
                            <td className={clsx(cell, 'text-center')}>{toDisplayDate(String(p.payment_date).slice(0, 10))}</td>
                            <td className={clsx(cell, 'text-right')}>{money(p.amount)}</td>
                            <td className={clsx(cell, 'text-right')}>{money(p.interest_paid)}</td>
                            <td className={clsx(cell, 'text-right')}>{money(p.principal_paid)}</td>
                            <td className={clsx(cell, 'text-right')}>{money(p.total_after)}</td>
                        </tr>
                    ))}
                    {rows.length > 1 && (
                        <tr className="bg-slate-50 font-bold">
                            <td className={cell}></td>
                            <td className={clsx(cell, 'text-center')}>Cộng</td>
                            <td className={clsx(cell, 'text-right')}>{money(sum('amount'))}</td>
                            <td className={clsx(cell, 'text-right')}>{money(sum('interest_paid'))}</td>
                            <td className={clsx(cell, 'text-right')}>{money(sum('principal_paid'))}</td>
                            <td className={cell}></td>
                        </tr>
                    )}
                </tbody>
            </table>
            <p className="mt-1 text-sm italic">Mỗi lần trả: trừ hết tiền lãi của các khoản trước, còn dư mới trừ vào gốc, khoản cũ nhất trước.</p>
        </div>
    );
}
