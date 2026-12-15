import { clsx } from 'clsx';
import { Paperclip } from 'lucide-react';
import { formatDate } from '../utils/dateUtils';
import { interestPeriod, txBalance } from '../utils/txBalance';

const money = (n) => n.toLocaleString('vi-VN');

export default function DebtHistoryEntry({ transaction: tx, typeName, onClick }) {
    const paid = tx.status === 'PAID';
    const content = tx.content?.trim();
    const balance = txBalance(tx);
    const { principal, interest, total, prepaid } = balance;
    const hasPrepaid = prepaid.total > 0;
    const showMath = !paid || interest > 0;
    const months = (tx.interest_calculation?.months || 0).toLocaleString('vi-VN', { maximumFractionDigits: 1 });
    const rate = Number(tx.interest_rate_snapshot || 0).toLocaleString('vi-VN');

    return (
        <li
            onClick={onClick}
            {...(onClick && {
                role: 'button',
                tabIndex: 0,
                onKeyDown: (e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onClick();
                    }
                },
            })}
            className={clsx(
                'px-4 py-3 transition-colors lg:px-5',
                paid && 'bg-emerald-50/60',
                onClick && 'cursor-pointer',
                onClick && (paid ? 'hover:bg-emerald-50' : 'hover:bg-slate-50')
            )}
        >
            <div className="flex items-start justify-between gap-3">
                <p className="line-clamp-3 min-w-0 whitespace-pre-wrap break-words font-semibold leading-snug text-slate-900">
                    {content || typeName}
                    {tx.image_drive_file_id && (
                        <Paperclip size={13} className="ml-1.5 inline align-[-1px] text-slate-400" role="img" aria-label="Có chứng từ" />
                    )}
                </p>
                <p className="shrink-0 text-right text-[13px] leading-snug text-slate-500 sm:flex sm:flex-row-reverse sm:gap-1.5">
                    <span className="block tabular-nums">{formatDate(tx.transaction_date)}</span>
                    {content && <span className="block">{typeName}<span className="hidden sm:inline"> ·</span></span>}
                </p>
            </div>

            {paid && (
                <p className="mt-1 flex items-baseline justify-between gap-3 text-[13px] font-medium leading-snug text-emerald-700">
                    <span>
                        Đã trả{tx.closed_at && ` ${formatDate(tx.closed_at)}`}{!showMath && ', không có lãi'}
                    </span>
                    {!showMath && <span className="shrink-0 text-sm font-bold tabular-nums text-slate-600">{money(principal)}</span>}
                </p>
            )}

            {showMath && (
                <dl
                    className={clsx(
                        'mt-2 grid grid-cols-[auto_minmax(0,1fr)_auto] gap-x-3 rounded-lg px-3 py-2 tabular-nums sm:grid-cols-3',
                        paid ? 'bg-emerald-100/50' : 'bg-slate-100/70'
                    )}
                >
                    <div>
                        <dt className="text-xs text-slate-500">{hasPrepaid && !paid ? 'Gốc còn' : 'Gốc'}</dt>
                        <dd className="text-slate-800">{money(principal)}</dd>
                    </div>
                    <div>
                        <dt className="whitespace-nowrap text-xs text-slate-500">{hasPrepaid && paid ? '+ Lãi' : `+ Lãi ${rate}% × ${hasPrepaid ? balance.months_since.toLocaleString('vi-VN') : months} th`}</dt>
                        <dd className="text-slate-800">{money(interest)}</dd>
                    </div>
                    <div className="text-right">
                        <dt className="text-xs text-slate-500">= {paid ? 'Tổng cộng' : 'Phải trả'}</dt>
                        <dd className={clsx('font-bold', paid ? 'text-slate-600' : 'text-blue-700')}>{money(total)}</dd>
                    </div>
                </dl>
            )}

            {hasPrepaid && (
                <p className="mt-1.5 text-[13px] tabular-nums text-emerald-700">
                    {paid ? 'Trong đó trả trước' : `Gốc ban đầu ${money(tx.amount)}, đã trả trước`} {money(prepaid.total)} (lãi {money(prepaid.interest)}, gốc {money(prepaid.principal)}){!paid && `; ${interestPeriod(balance)}`}
                </p>
            )}
        </li>
    );
}
