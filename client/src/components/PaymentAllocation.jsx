import { clsx } from 'clsx';
import { toDisplayDate } from '../utils/dateUtils';
import { interestPeriod } from '../utils/txBalance';

const money = (n) => Number(n || 0).toLocaleString('vi-VN');

/** Bảng giải trình một lần trả: nợ trước, trừ vào lãi và gốc của từng khoản, còn lại. */
export default function PaymentAllocation({ payment, className }) {
    return (
        <div className={clsx('tabular-nums', className)}>
            <dl className="space-y-1.5 border-b border-slate-200 pb-3 text-sm">
                {[
                    ['Nợ đến ngày trả', money(payment.total_before)],
                    ['Trừ vào lãi', `− ${money(payment.interest_paid)}`],
                    ['Trừ vào gốc', `− ${money(payment.principal_paid)}`],
                ].map(([label, value]) => (
                    <div key={label} className="flex justify-between gap-3">
                        <dt className="text-slate-600">{label}</dt>
                        <dd className="font-semibold text-slate-900">{value}</dd>
                    </div>
                ))}
                <div className="flex items-baseline justify-between gap-3 pt-1">
                    <dt className="font-semibold text-slate-900">Còn nợ sau khi trả</dt>
                    <dd className="text-lg font-bold text-blue-700">{money(payment.total_after)} ₫</dd>
                </div>
            </dl>

            <ol className="divide-y divide-slate-100" aria-label="Phân bổ theo từng khoản">
                {payment.lines.map((line) => (
                    <li key={line.transaction_id} className="py-3 text-[13px] leading-relaxed">
                        <p className="flex items-baseline justify-between gap-3">
                            <span className="min-w-0 whitespace-pre-line break-words text-sm font-semibold text-slate-900">{line.content?.trim() || line.transaction_id}</span>
                            {line.closed ? (
                                <span className="shrink-0 font-semibold text-emerald-700">Đã tất toán</span>
                            ) : (
                                <span className="shrink-0 font-semibold text-slate-900">Còn {money(line.principal_after + line.interest_after)}</span>
                            )}
                        </p>
                        <p className="text-slate-600">
                            {toDisplayDate(String(line.transaction_date).slice(0, 10))} · Gốc {money(line.principal_before)} + lãi {money(line.interest_before)} ({money(line.rate)}% × {money(line.months_since)} th{line.since && `, ${interestPeriod(line)}`})
                        </p>
                        {line.interest_paid + line.principal_paid > 0 ? (
                            <p className="text-emerald-700">
                                {[line.interest_paid > 0 && `Trừ lãi ${money(line.interest_paid)}`, line.principal_paid > 0 && `Trừ gốc ${money(line.principal_paid)}`].filter(Boolean).join(' · ')}
                            </p>
                        ) : (
                            <p className="text-slate-500">Chưa trừ lần này</p>
                        )}
                    </li>
                ))}
            </ol>
        </div>
    );
}
