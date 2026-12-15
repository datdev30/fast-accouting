import { useEffect, useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useToast } from '../context/ToastContext';
import { createPayment, previewPayment } from '../services/api';
import { getApiErrorMessage } from '../utils/errorMessage';
import { readMoney } from '../utils/numberToWords';
import AppModal from './AppModal';
import Button from './Button';
import DateInput from './DateInput';
import PaymentAllocation from './PaymentAllocation';
import PaymentImpact from './PaymentImpact';

const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);

/**
 * Form ghi nhận khách trả một phần nợ; bảng phân bổ do máy chủ tính thử khi gõ.
 * Có payment thì là sửa lần trả đó: điền sẵn số cũ, lưu sẽ thay lần cũ bằng lần mới.
 */
export default function PartialPaymentModal({ customerId, payment, onClose }) {
    const queryClient = useQueryClient();
    const { showToast } = useToast();
    const [amount, setAmount] = useState(payment ? String(payment.amount) : '');
    const [date, setDate] = useState(() => (payment ? String(payment.payment_date).slice(0, 10) : today()));
    const [note, setNote] = useState(payment?.note ?? '');
    const [pin, setPin] = useState('');
    const [query, setQuery] = useState(null);

    // Chờ ngừng gõ rồi mới hỏi máy chủ
    useEffect(() => {
        const id = setTimeout(() => setQuery(Number(amount) > 0 && date ? { amount: Number(amount), payment_date: date } : null), 300);
        return () => clearTimeout(id);
    }, [amount, date]);

    const base = { customer_id: customerId, ...(payment && { replaces: payment._id }) };
    const preview = useQuery({
        queryKey: ['payment-preview', base, query],
        queryFn: () => previewPayment({ ...base, ...query }),
        enabled: Boolean(query),
        placeholderData: keepPreviousData,
        retry: false,
        gcTime: 0,
    });
    // Chỉ cho ghi khi bảng đang hiện đúng với số tiền và ngày trên form
    const isCurrent = query?.amount === Number(amount) && query?.payment_date === date && preview.isSuccess && !preview.isFetching;

    const mutation = useMutation({
        mutationFn: createPayment,
        onSuccess: (saved) => {
            queryClient.invalidateQueries();
            showToast('Thành công', `${payment ? 'Đã sửa thành' : 'Đã ghi nhận'} ${saved.amount.toLocaleString('vi-VN')} ₫`, 'success');
            onClose();
        },
        onError: (error) => {
            setPin('');
            if (error.response?.status === 409) preview.refetch();
        },
    });

    const handleSubmit = (e) => {
        e.preventDefault();
        if (!isCurrent || mutation.isPending) return;
        mutation.mutate({ ...base, ...query, note: note.trim(), pin, token: preview.data.token });
    };

    const row = 'grid grid-cols-[6rem_minmax(0,1fr)] items-center gap-3 border-b border-slate-100 px-5 transition-colors focus-within:bg-blue-50 focus-within:shadow-[inset_3px_0_0_#1d4ed8]';
    const field = 'h-14 w-full bg-transparent text-right text-[15px] font-semibold text-slate-900 !outline-none placeholder:font-normal placeholder:text-slate-400';
    const amountText = amount ? Number(amount).toLocaleString('vi-VN') : '';

    return (
        <AppModal
            isOpen
            onClose={onClose}
            title={payment ? 'Sửa lần trả' : 'Khách trả một phần'}
            size="4xl"
            closeOnBackdrop={false}
            bodyClassName="!p-0"
            footer={
                <div className="modal-actions w-full">
                    <Button action="cancel" onClick={onClose} />
                    <Button type="submit" form="partial-payment-form" action="save" loading={mutation.isPending} disabled={!isCurrent || pin.length !== 4}>
                        {payment ? 'Lưu thay đổi' : 'Ghi nhận'}
                    </Button>
                </div>
            }
        >
            <div className="lg:grid lg:min-h-[min(28rem,calc(90dvh-10rem))] lg:grid-cols-[5fr_6fr]">
                <form id="partial-payment-form" onSubmit={handleSubmit} className="flex flex-col lg:border-r lg:border-slate-200">
                    <div className="bg-blue-700 px-5 py-5 text-center text-white lg:flex lg:flex-1 lg:flex-col lg:justify-center">
                        <label htmlFor="pay-amount" className="block font-semibold !text-white">Số tiền khách trả</label>
                        <div className="mx-auto mt-1 flex w-fit max-w-full items-baseline justify-center border-b-2 border-white/30 px-2 focus-within:border-white">
                            <input
                                id="pay-amount"
                                type="text"
                                inputMode="numeric"
                                autoComplete="off"
                                required
                                className="min-w-0 max-w-full bg-transparent text-center text-3xl font-bold tabular-nums text-white caret-white !outline-none placeholder:text-white/60 lg:text-4xl"
                                style={{ width: `${(amountText.length || 1) + 1}ch` }}
                                value={amountText}
                                onChange={(e) => setAmount(e.target.value.replace(/\D/g, '').slice(0, 12))}
                                placeholder="0"
                            />
                            <span className="shrink-0 text-2xl font-bold text-white/85">₫</span>
                        </div>
                        {Number(amount) > 0 && <p className="mt-2 text-[13px] text-white/85">{readMoney(Number(amount))}</p>}
                        <div className="mt-3 flex flex-wrap justify-center gap-2">
                            {[['+1tr', 1_000_000], ['+5tr', 5_000_000], ['+10tr', 10_000_000]].map(([label, step]) => (
                                <button
                                    key={label}
                                    type="button"
                                    className="chip border-transparent bg-white/15 text-white hover:border-transparent hover:bg-white/25 focus-visible:outline-white"
                                    onClick={() => setAmount((prev) => String(Number(prev) + step))}
                                >
                                    {label}
                                </button>
                            ))}
                        </div>
                    </div>
                    <div className={row}>
                        <label htmlFor="pay-date" className="text-[13px] text-slate-600">Ngày trả</label>
                        <DateInput id="pay-date" required className={field} value={date} onChange={(e) => setDate(e.target.value)} />
                    </div>
                    <div className={row}>
                        <label htmlFor="pay-note" className="text-[13px] text-slate-600">Ghi chú</label>
                        <input id="pay-note" type="text" maxLength={200} autoComplete="off" className={field} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Tiền mặt, chuyển khoản…" />
                    </div>
                    <div className={row}>
                        <label htmlFor="pay-pin" className="text-[13px] text-slate-600">Mã PIN</label>
                        <input id="pay-pin" type="password" required inputMode="numeric" autoComplete="off" maxLength={4} className={field} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} placeholder="4 chữ số" />
                    </div>
                    {mutation.isError && <p role="alert" className="bg-red-50 px-5 py-3 text-sm font-medium text-red-700">{getApiErrorMessage(mutation.error, 'Ghi nhận khoản trả')}</p>}
                </form>

                <section className="px-5 py-4" aria-label="Phân bổ khoản trả" aria-live="polite">
                    <h3 className="font-heading font-bold text-slate-900">Tiền được trừ vào đâu</h3>
                    <p className="mb-3 mt-0.5 text-[13px] text-slate-600">Trừ hết lãi đến ngày trả của mọi khoản, còn dư mới giảm gốc, khoản cũ trước.</p>
                    {!query ? (
                        <p className="py-8 text-center text-sm text-slate-500">Nhập số tiền để xem bảng phân bổ.</p>
                    ) : preview.isError ? (
                        <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-sm font-medium text-red-700">{getApiErrorMessage(preview.error, 'Tính phân bổ')}</p>
                    ) : !preview.data ? (
                        <p className="py-8 text-center text-sm text-slate-500">Đang tính…</p>
                    ) : (
                        <>
                            <PaymentAllocation payment={preview.data} className={isCurrent ? undefined : 'opacity-50'} />
                            {preview.data.later_count > 0 && (
                                <p className="border-t border-slate-100 pt-3 text-[13px] text-slate-600">{preview.data.later_count} khoản phát sinh sau ngày trả không tính vào lần này.</p>
                            )}
                            {(payment || preview.data.recalculated.length > 0) && (
                                <div className="border-t border-slate-200 pt-3">
                                    <PaymentImpact preview={preview.data} />
                                </div>
                            )}
                        </>
                    )}
                </section>
            </div>
        </AppModal>
    );
}
