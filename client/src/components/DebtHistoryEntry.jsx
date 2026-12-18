import { clsx } from 'clsx';
import { Paperclip } from 'lucide-react';
import { formatDate } from '../utils/dateUtils';
import { asSettled, interestMonths, interestPeriod, txBalance } from '../utils/txBalance';

const money = (n) => n.toLocaleString('vi-VN');

/** Một khoản trong lịch sử: ngày bên trái, nội dung ở giữa, gốc + lãi + phải trả bên phải. */
export default function DebtHistoryEntry({ transaction: tx, typeName, onClick }) {
    const paid = tx.status === 'PAID';
    const content = tx.content?.trim();
    const date = formatDate(tx.transaction_date);
    const shown = asSettled(tx);
    const balance = txBalance(shown);
    const { principal, interest, total, prepaid } = balance;
    const hasPrepaid = prepaid.total > 0;
    const period = interestPeriod(balance);
    const months = interestMonths(shown).toLocaleString('vi-VN', { maximumFractionDigits: 1 });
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
                'grid grid-cols-[3rem_minmax(0,1fr)] gap-x-3 gap-y-2 px-4 py-3 transition-colors sm:grid-cols-[6.5rem_minmax(0,1fr)] lg:grid-cols-[6.5rem_minmax(0,1fr)_27rem] lg:gap-x-5 lg:px-5',
                paid && 'bg-emerald-50/60',
                onClick && 'cursor-pointer',
                onClick && (paid ? 'hover:bg-emerald-50' : 'hover:bg-slate-50')
            )}
        >
            <p className="font-bold leading-snug tabular-nums text-slate-900">
                {date.slice(0, 5)}<span className="hidden sm:inline">{date.slice(5)}</span>
            </p>

            <div className="min-w-0 text-[13px] leading-snug">
                <p className="whitespace-pre-wrap break-words text-base font-semibold leading-snug text-slate-900">
                    {content || typeName}
                    {tx.image_drive_file_id && (
                        <Paperclip size={13} className="ml-1.5 inline align-[-1px] text-slate-400" role="img" aria-label="Có chứng từ" />
                    )}
                </p>
                {content && <p className="mt-0.5 text-slate-500">{typeName}</p>}
                {paid && (
                    <p className="mt-0.5 font-medium text-emerald-700">
                        Đã trả{tx.closed_at && ` ${formatDate(tx.closed_at)}`}{interest <= 0 && ', không có lãi'}
                    </p>
                )}
                {hasPrepaid && (
                    <p className="mt-0.5 tabular-nums text-emerald-700">
                        {paid && !balance.settled ? 'Trong đó trả trước' : `Gốc ban đầu ${money(tx.amount)}, đã trả trước`} {money(prepaid.total)} (lãi {money(prepaid.interest)}, gốc {money(prepaid.principal)}){(!paid || balance.settled) && period && `; ${period}`}
                    </p>
                )}
            </div>

            <dl className="col-span-full grid grid-cols-[auto_minmax(0,1fr)_auto] gap-x-3 tabular-nums sm:col-span-1 sm:col-start-2 sm:grid-cols-3 lg:col-start-3 lg:row-start-1 lg:text-right">
                <div>
                    <dt className="text-xs text-slate-500">{hasPrepaid && !paid ? 'Gốc còn' : 'Gốc'}</dt>
                    <dd className="text-slate-800">{money(principal)}</dd>
                </div>
                <div>
                    <dt className="whitespace-nowrap text-xs text-slate-500">{paid && (hasPrepaid || interest <= 0) ? 'Lãi' : `Lãi ${rate}% × ${months} th`}</dt>
                    <dd className="text-slate-800">{money(interest)}</dd>
                </div>
                <div className="text-right">
                    <dt className="text-xs text-slate-500">{paid ? 'Tổng cộng' : 'Phải trả'}</dt>
                    <dd className={clsx('font-bold', paid ? 'text-slate-600' : 'text-blue-700')}>{money(total)}</dd>
                </div>
            </dl>
        </li>
    );
}
