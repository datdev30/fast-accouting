import { clsx } from 'clsx';
import DateInput from './DateInput';
import { todayYmd } from '../utils/dateUtils';
import { readMoney } from '../utils/numberToWords';

const MAX_TX_AMOUNT = 999_999_999_999;

/**
 * Các ô nhập của một giao dịch, dùng chung cho form tạo và form sửa.
 * customerField, receiptField là hàng Khách hàng và Chứng từ do trang gọi cung cấp.
 */
export default function TransactionFields({ formData, setFormData, configs, showStatus, customerField, receiptField }) {
    return (
        <div className="lg:grid lg:min-h-[min(28rem,calc(90dvh-10rem))] lg:grid-cols-[5fr_6fr]">
            <div className="flex flex-col lg:border-r lg:border-slate-200">
                <div className={clsx('border-b border-slate-100 px-5 py-5 text-center transition-colors lg:flex lg:flex-1 lg:flex-col lg:justify-center', showStatus && formData.status === 'PAID' ? 'bg-emerald-50 text-emerald-800' : 'bg-slate-50 text-ink')}>
                    <label htmlFor="tx-amount" className="block font-semibold !text-slate-600">Số tiền gốc</label>
                    <div className="mx-auto mt-1 flex w-fit max-w-full items-baseline justify-center border-b-2 border-slate-300 px-2 focus-within:border-ink">
                        <input
                            id="tx-amount"
                            type="text"
                            inputMode="numeric"
                            required
                            className="min-w-0 max-w-full bg-transparent text-center text-3xl font-bold tabular-nums text-ink lg:text-4xl !outline-none placeholder:text-slate-400"
                            style={{ width: `${(formData.amount ? Number(formData.amount).toLocaleString('vi-VN').length : 1) + 1}ch` }}
                            value={formData.amount ? Number(formData.amount).toLocaleString('vi-VN') : ''}
                            onChange={e => {
                                const rawValue = e.target.value.replace(/\D/g, '').slice(0, 12);
                                setFormData({ ...formData, amount: rawValue });
                            }}
                            placeholder="0"
                        />
                        <span className="shrink-0 text-2xl font-bold text-slate-500">₫</span>
                    </div>
                    {Number(formData.amount) > 0 && (
                        <p className="mt-2 text-[13px] text-slate-500">{readMoney(Number(formData.amount))}</p>
                    )}
                    <div className="mt-3 flex flex-wrap justify-center gap-2">
                        {[['+1tr', 1_000_000], ['+5tr', 5_000_000], ['+10tr', 10_000_000]].map(([label, step]) => (
                            <button
                                key={label}
                                type="button"
                                className="chip hover:border-slate-300"
                                onClick={() => setFormData((prev) => ({
                                    ...prev,
                                    amount: String(Math.min(MAX_TX_AMOUNT, (Number(prev.amount) || 0) + step)),
                                }))}
                            >
                                {label}
                            </button>
                        ))}
                        <button
                            type="button"
                            className="chip hover:border-slate-300"
                            onClick={() => setFormData((prev) => {
                                const next = (Number(prev.amount) || 0) * 1000;
                                return next <= MAX_TX_AMOUNT ? { ...prev, amount: String(next) } : prev;
                            })}
                            aria-label="Nhân 1000"
                        >
                            000
                        </button>
                    </div>
                </div>

                {customerField}

                <div className="grid grid-cols-[6rem_minmax(0,1fr)] items-center gap-3 border-b border-slate-100 px-5 lg:border-b-0 transition-colors focus-within:bg-slate-50 focus-within:shadow-[inset_3px_0_0_var(--color-ink)]">
                    <label htmlFor="tx-date" className="text-[13px] text-slate-600">Ngày</label>
                    <DateInput
                        id="tx-date"
                        required
                        className="h-14 w-full bg-transparent text-right text-[15px] font-semibold text-slate-900 !outline-none placeholder:font-normal placeholder:text-slate-400 tabular-nums"
                        value={formData.transaction_date}
                        onChange={e => setFormData({ ...formData, transaction_date: e.target.value })}
                    />
                </div>
            </div>

            <div className="flex flex-col">
                <div className="border-b border-slate-100 px-5 py-4" role="group" aria-labelledby="tx-type-label">
                    <p id="tx-type-label" className="text-[13px] text-slate-600">Loại giao dịch và lãi mỗi tháng</p>
                    {/* Ô ẩn để form báo thiếu khi chưa chọn loại */}
                    <input
                        required
                        className="sr-only"
                        tabIndex={-1}
                        aria-label="Loại giao dịch và lãi suất"
                        value={formData.type}
                        onChange={() => {}}
                        onFocus={(e) => e.target.parentElement.querySelector('button')?.focus()}
                    />
                    <div className="mt-2 grid grid-cols-2 gap-2 lg:gap-3">
                        {configs?.map((config) => {
                            const selected = formData.type === config.code;
                            return (
                                <button
                                    key={config.code}
                                    type="button"
                                    aria-pressed={selected}
                                    onClick={() => setFormData({ ...formData, type: config.code })}
                                    className={clsx(
                                        'flex min-h-[var(--tap-min)] items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-[13px] font-semibold leading-tight transition-colors lg:min-h-12 lg:text-sm',
                                        selected ? 'border-ink bg-ink text-white' : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50'
                                    )}
                                >
                                    <span className="min-w-0 break-words">{config.name}</span>
                                    <span className={clsx('shrink-0 tabular-nums', selected ? 'text-white/85' : 'text-slate-500')}>
                                        {Number(config.rate_per_month ?? config.interest_rate ?? config.rate ?? 0).toLocaleString('vi-VN')}%
                                    </span>
                                </button>
                            );
                        })}
                    </div>
                </div>

                <div className="border-b border-slate-100 px-5 pb-2 pt-4 transition-colors lg:flex lg:flex-1 lg:flex-col focus-within:bg-slate-50 focus-within:shadow-[inset_3px_0_0_var(--color-ink)]">
                    <label htmlFor="tx-content" className="block text-[13px] text-slate-600">Nội dung</label>
                    <textarea
                        id="tx-content"
                        required
                        rows={2}
                        className="mt-1 w-full resize-none bg-transparent text-[15px] lg:min-h-24 lg:flex-1 font-medium leading-relaxed text-slate-900 !outline-none placeholder:font-normal placeholder:text-slate-400"
                        value={formData.content}
                        onChange={e => setFormData({ ...formData, content: e.target.value })}
                        placeholder="Ví dụ: 3 tạ NPK Nga x 17"
                    />
                </div>

                {receiptField}

                {showStatus && (
                    <div className="flex items-center justify-between gap-3 border-t border-slate-100 px-5 py-3">
                        <p className="text-[13px] text-slate-600">Trạng thái</p>
                        <div className="grid w-52 grid-cols-2 rounded-xl bg-slate-100 p-1 text-sm font-semibold" role="radiogroup" aria-label="Trạng thái">
                            {[['OPEN', 'Chưa trả', 'text-blue-700'], ['PAID', 'Đã trả', 'text-emerald-700']].map(([nextStatus, label, tone]) => (
                                <button
                                    key={nextStatus}
                                    type="button"
                                    role="radio"
                                    aria-checked={formData.status === nextStatus}
                                    onClick={() => {
                                        if (formData.status === nextStatus) return;
                                        setFormData(prev => ({
                                            ...prev,
                                            status: nextStatus,
                                            closed_at:
                                                nextStatus === 'PAID'
                                                    ? (() => {
                                                        const today = todayYmd();
                                                        const candidate = prev.closed_at || today;
                                                        const txDate = new Date(prev.transaction_date);
                                                        const payDate = new Date(candidate);
                                                        if (!isNaN(txDate.getTime()) && !isNaN(payDate.getTime()) && payDate < txDate) {
                                                            return prev.transaction_date;
                                                        }
                                                        return candidate;
                                                    })()
                                                    : ''
                                        }));
                                    }}
                                    className={clsx(
                                        'flex min-h-[var(--tap-min)] items-center justify-center rounded-lg transition-colors',
                                        formData.status === nextStatus ? `bg-white shadow ${tone}` : 'text-slate-500'
                                    )}
                                >
                                    {label}
                                </button>
                            ))}
                        </div>
                    </div>
                )}
                {showStatus && formData.status === 'PAID' && (
                    <div className="grid grid-cols-[6rem_minmax(0,1fr)] items-center gap-3 border-t border-slate-100 px-5 transition-colors focus-within:bg-blue-50/60">
                        <label htmlFor="tx-closed-at" className="text-[13px] text-slate-600">Ngày trả</label>
                        <DateInput
                            id="tx-closed-at"
                            required
                            className="h-14 w-full bg-transparent text-right text-[15px] font-semibold text-slate-900 outline-none placeholder:font-normal placeholder:text-slate-400 tabular-nums"
                            value={formData.closed_at}
                            onChange={e => setFormData({ ...formData, closed_at: e.target.value })}
                        />
                    </div>
                )}
            </div>
        </div>
    );
}
