import { toDisplayDate } from '../utils/dateUtils';

const money = (n) => Number(n || 0).toLocaleString('vi-VN');

/** Ảnh hưởng của việc sửa hoặc hủy một lần trả: các lần sau tính lại ra sao và số nợ đến hôm nay. */
export default function PaymentImpact({ preview }) {
    return (
        <div className="text-left tabular-nums">
            {preview.recalculated.length > 0 && (
                <>
                    <h4 className="text-sm font-bold text-slate-900">Các lần trả được tính lại</h4>
                    <ul className="mb-3 divide-y divide-slate-100">
                        {preview.recalculated.map((p) => (
                            <li key={p._id} className="py-2 text-[13px] leading-relaxed text-slate-600">
                                <p className="flex justify-between gap-3 text-sm font-semibold text-slate-900">
                                    <span>{toDisplayDate(String(p.payment_date).slice(0, 10))}</span>
                                    <span>{money(p.amount)} ₫</span>
                                </p>
                                <p>Trừ lãi {money(p.before.interest_paid)} → <span className="font-semibold text-slate-900">{money(p.after.interest_paid)}</span></p>
                                <p>Trừ gốc {money(p.before.principal_paid)} → <span className="font-semibold text-slate-900">{money(p.after.principal_paid)}</span></p>
                                {p.lines?.length > 0 && (
                                    <ul className="mt-1.5 space-y-1 border-l-2 border-amber-200 pl-3 text-xs">
                                        {p.lines.map((l) => (
                                            <li key={l.transaction_id}>
                                                <span className="font-semibold text-slate-800">{l.content?.trim().split('\n')[0] || l.transaction_id}</span>
                                                {': nợ trước '}{money(l.before.due)} → <span className="font-semibold text-slate-900">{money(l.after.due)}</span>
                                                {', trừ lãi '}{money(l.before.interest_paid)} → <span className="font-semibold text-slate-900">{money(l.after.interest_paid)}</span>
                                                {', trừ gốc '}{money(l.before.principal_paid)} → <span className="font-semibold text-slate-900">{money(l.after.principal_paid)}</span>
                                            </li>
                                        ))}
                                    </ul>
                                )}
                            </li>
                        ))}
                    </ul>
                </>
            )}
            <dl className="space-y-1.5 border-t border-slate-200 pt-3 text-sm">
                <div className="flex justify-between gap-3">
                    <dt className="text-slate-600">Nợ đến hôm nay, hiện tại</dt>
                    <dd className="font-semibold text-slate-900">{money(preview.debt_before)} ₫</dd>
                </div>
                <div className="flex items-baseline justify-between gap-3">
                    <dt className="font-semibold text-slate-900">Nợ đến hôm nay, sau khi lưu</dt>
                    <dd className="text-lg font-bold text-blue-700">{money(preview.debt_after)} ₫</dd>
                </div>
            </dl>
        </div>
    );
}
