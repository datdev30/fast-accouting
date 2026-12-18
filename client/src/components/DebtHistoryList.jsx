import DebtHistoryEntry from './DebtHistoryEntry';
import { formatDate } from '../utils/dateUtils';
import { asSettled, txBalance } from '../utils/txBalance';

/** Lịch sử giao dịch gom theo tháng, mới nhất trước. onSelect có thì bấm được từng dòng. */
export default function DebtHistoryList({ transactions, configs, onSelect }) {
    const groups = [];
    for (const tx of [...transactions].sort((a, b) => new Date(b.transaction_date) - new Date(a.transaction_date))) {
        const month = formatDate(tx.transaction_date).slice(3) || 'khác';
        let group = groups.at(-1);
        if (group?.month !== month) groups.push((group = { month, items: [], total: 0 }));
        group.items.push(tx);
        group.total += txBalance(asSettled(tx)).total;
    }

    return (
        <div className="space-y-4 bg-slate-100 py-4 sm:px-4">
            {groups.map(({ month, items, total }) => (
                <section key={month} aria-label={`Tháng ${month}`} className="border-y border-slate-200 bg-white sm:overflow-clip sm:rounded-xl sm:border">
                    <p className="sticky top-0 z-[1] flex items-baseline justify-between gap-3 border-b border-slate-200 bg-slate-50 px-4 py-2.5 lg:px-5">
                        <span className="font-bold text-slate-900">
                            Tháng {month} <span className="ml-1 text-[13px] font-normal text-slate-500">{items.length} khoản</span>
                        </span>
                        <span className="text-sm font-bold tabular-nums text-slate-900">{total.toLocaleString('vi-VN')} ₫</span>
                    </p>
                    <ol className="divide-y divide-slate-100">
                        {items.map((tx) => (
                            <DebtHistoryEntry
                                key={tx._id}
                                transaction={tx}
                                typeName={configs?.find((c) => c.code === tx.type)?.name || tx.type}
                                onClick={onSelect && (() => onSelect(tx))}
                            />
                        ))}
                    </ol>
                </section>
            ))}
        </div>
    );
}
