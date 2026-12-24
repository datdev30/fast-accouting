import { clsx } from 'clsx';
import { toDisplayDate } from '../utils/dateUtils';
import { interestPeriod } from '../utils/txBalance';

const money = (n) => Number(n || 0).toLocaleString('vi-VN');
const GRID = 'grid grid-cols-3 gap-x-2 gap-y-1 @xl:grid-cols-[minmax(0,1fr)_7.5rem_6.5rem_6.5rem_7rem] @min-[62rem]:grid-cols-[minmax(5.5rem,0.8fr)_minmax(8rem,2fr)_minmax(5.5rem,1fr)_minmax(9rem,1.4fr)_repeat(5,minmax(5.5rem,1fr))] @min-[62rem]:gap-x-3';
const WIDE = 'hidden @min-[62rem]:block';
const RATE = 'hidden pl-6 @min-[62rem]:block';
const WIDE_NUM = 'hidden text-right @min-[62rem]:block';
const cell = (n) => (n > 0 ? `− ${money(n)}` : <span className="text-slate-400">—</span>);

/** Một ô nhãn nhỏ cho thông tin của khoản khi không đủ chỗ chia cột. */
function Chip({ label, className, children }) {
    return (
        <li className={clsx('inline-flex items-baseline gap-1 rounded-md bg-white px-2 py-0.5 ring-1 ring-slate-200', className)}>
            <span className="text-slate-500">{label}</span>
            <span className="font-semibold text-slate-800">{children}</span>
        </li>
    );
}

/** Một ô số; trên điện thoại kèm nhãn cột vì không có hàng tiêu đề. */
function Figure({ label, className, children }) {
    return (
        <div role="cell" className={clsx('text-right', className)}>
            <span className="block text-[11px] font-normal text-slate-500 @xl:hidden">{label}</span>
            {children}
        </div>
    );
}

/** Bảng giải trình một lần trả: nợ trước, khách trả, còn nợ, rồi phần trừ vào lãi và gốc của từng khoản. */
export default function PaymentAllocation({ payment, className }) {
    const paid = payment.interest_paid + payment.principal_paid;
    const sum = (key) => payment.lines.reduce((total, line) => total + line[key], 0);
    const interestShare = paid > 0 ? (payment.interest_paid / paid) * 100 : 0;

    return (
        <div className={clsx('@container tabular-nums', className)}>
            <dl className="grid grid-cols-2 gap-2 @xl:grid-cols-3">
                {[
                    ['Nợ trước khi trả', money(payment.total_before), 'bg-white text-slate-900 ring-1 ring-slate-200', 'text-slate-600'],
                    ['Khách trả', `− ${money(paid)}`, 'bg-emerald-50 text-emerald-800', 'text-emerald-700'],
                    ['Còn nợ sau khi trả', money(payment.total_after), 'bg-blue-50 text-blue-800', 'text-blue-700'],
                ].map(([label, value, box, labelColor], i) => (
                    <div key={label} className={clsx('min-w-0 rounded-xl px-3 py-2', box, i === 2 && 'col-span-2 @xl:col-span-1')}>
                        <dt className={clsx('text-xs', labelColor)}>{label}</dt>
                        <dd className="text-base font-bold [overflow-wrap:anywhere] @xl:text-lg">{value}</dd>
                    </div>
                ))}
            </dl>

            {paid > 0 && (
                <div className="mt-3" aria-hidden>
                    <div className="flex h-2 gap-0.5 overflow-hidden rounded-full">
                        {payment.interest_paid > 0 && <div className="bg-amber-400" style={{ width: `${interestShare}%` }} />}
                        {payment.principal_paid > 0 && <div className="flex-1 bg-blue-500" />}
                    </div>
                    <div className="mt-1.5 flex justify-between gap-3 text-xs text-slate-600">
                        <span><span className="mr-1.5 inline-block size-2.5 rounded-sm bg-amber-400 align-[-1px]" />Trừ lãi {money(payment.interest_paid)}</span>
                        <span><span className="mr-1.5 inline-block size-2.5 rounded-sm bg-blue-500 align-[-1px]" />Trừ gốc {money(payment.principal_paid)}</span>
                    </div>
                </div>
            )}
            <p className="sr-only">Trừ lãi {money(payment.interest_paid)}, trừ gốc {money(payment.principal_paid)}</p>

            <div className="mt-3 text-[13px]" role="table" aria-label="Phân bổ theo từng khoản">
                <div role="row" className={clsx(GRID, 'hidden border-b border-slate-200 py-1.5 text-xs text-slate-500 @xl:grid')}>
                    {[['Ngày', WIDE], ['Khoản'], ['Gốc', WIDE_NUM], ['Lãi suất × tháng', RATE], ['Lãi', WIDE_NUM], ['Nợ trước', 'text-right'], ['Trừ lãi', 'text-right'], ['Trừ gốc', 'text-right'], ['Còn lại', 'text-right']].map(([h, c]) => (
                        <span key={h} role="columnheader" className={c}>{h}</span>
                    ))}
                </div>
                {payment.lines.map((line) => {
                    const before = line.principal_before + line.interest_before;
                    return (
                        <div key={line.transaction_id} role="row" className={clsx(GRID, 'border-b border-slate-200/70 py-2.5 @xl:items-center')}>
                            <div role="cell" className={WIDE}>{toDisplayDate(String(line.transaction_date).slice(0, 10))}</div>
                            <div role="cell" className="col-span-3 @xl:col-span-1">
                                <p className="text-xs font-semibold tabular-nums text-slate-500 @min-[62rem]:hidden">{toDisplayDate(String(line.transaction_date).slice(0, 10))}</p>
                                <p className="whitespace-pre-line break-words text-sm font-semibold text-slate-900">{line.content?.trim() || line.transaction_id}</p>
                                <ul className="mt-1.5 flex flex-wrap gap-1.5 text-xs @min-[62rem]:hidden" aria-label="Thông tin khoản">
                                    <Chip label="Lãi suất">{money(line.rate)}% × {money(line.months_since)} tháng</Chip>
                                    {line.since && <Chip label="Lãi từ">{toDisplayDate(String(line.since).slice(0, 10))}</Chip>}
                                    {line.interest_carried > 0 && <Chip label="Lãi cũ">{money(line.interest_carried)}</Chip>}
                                    <Chip label="Nợ trước" className="@xl:hidden">{money(before)}</Chip>
                                </ul>
                            </div>
                            <div role="cell" className={WIDE_NUM}>{money(line.principal_before)}</div>
                            <div role="cell" className={RATE}>
                                {money(line.rate)}% × {money(line.months_since)} th
                                {line.since && <span className="block text-xs text-slate-500">{interestPeriod(line)}</span>}
                            </div>
                            <div role="cell" className={WIDE_NUM}>{money(line.interest_before)}</div>
                            <div role="cell" className="hidden text-right @xl:block">
                                {money(before)}
                                <span className="block text-xs text-slate-500 @min-[62rem]:hidden">gốc {money(line.principal_before)}</span>
                            </div>
                            <Figure label="Trừ lãi">{cell(line.interest_paid)}</Figure>
                            <Figure label="Trừ gốc">{cell(line.principal_paid)}</Figure>
                            <Figure label="Còn lại" className="font-semibold text-slate-900">
                                {line.closed ? <span className="text-emerald-700">Tất toán</span> : money(line.principal_after + line.interest_after)}
                            </Figure>
                        </div>
                    );
                })}
                <div role="row" className={clsx(GRID, 'py-2.5 font-bold text-slate-900')}>
                    <span role="cell" className="col-span-3 @xl:col-span-1 @min-[62rem]:col-span-2">Cộng</span>
                    <span role="cell" className={WIDE_NUM}>{money(sum('principal_before'))}</span>
                    <span role="cell" className={WIDE} />
                    <span role="cell" className={WIDE_NUM}>{money(sum('interest_before'))}</span>
                    <span role="cell" className="hidden text-right @xl:block">{money(payment.total_before)}</span>
                    <Figure label="Trừ lãi">{cell(payment.interest_paid)}</Figure>
                    <Figure label="Trừ gốc">{cell(payment.principal_paid)}</Figure>
                    <Figure label="Còn lại" className="text-blue-700">{money(payment.total_after)}</Figure>
                </div>
            </div>
        </div>
    );
}
