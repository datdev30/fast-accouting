import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronDown, StickyNote } from 'lucide-react';
import { clsx } from 'clsx';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { deletePayment, getPayments, previewVoidPayment, voidPayment } from '../services/api';
import { formatDate, toDisplayDate } from '../utils/dateUtils';
import { getApiErrorMessage } from '../utils/errorMessage';
import Button from './Button';
import DeleteConfirmationModal from './DeleteConfirmationModal';
import PartialPaymentModal from './PartialPaymentModal';
import PaymentAllocation from './PaymentAllocation';
import PaymentImpact from './PaymentImpact';

const money = (n) => Number(n || 0).toLocaleString('vi-VN');
const payDay = (p) => toDisplayDate(String(p.payment_date).slice(0, 10));

/** Nhật ký các lần khách trả một phần, mở từng dòng để xem bảng phân bổ đã ghi. */
export default function PaymentLog({ customerId }) {
    const queryClient = useQueryClient();
    const { showToast } = useToast();
    const { user } = useAuth();
    const [voiding, setVoiding] = useState(null);
    const [editing, setEditing] = useState(null);
    const [removing, setRemoving] = useState(null);

    const { data: payments, error, refetch } = useQuery({
        queryKey: ['payments', customerId],
        queryFn: () => getPayments(customerId),
        retry: 1,
    });
    const voidPreview = useQuery({
        queryKey: ['payment-void-preview', voiding?._id],
        queryFn: () => previewVoidPayment(voiding._id),
        enabled: Boolean(voiding),
        retry: false,
        gcTime: 0,
        refetchOnWindowFocus: false,
    });

    const voidMutation = useMutation({
        mutationFn: (pin) => voidPayment({ id: voiding._id, token: voidPreview.data.token, pin }),
        onSuccess: () => {
            queryClient.invalidateQueries();
            setVoiding(null);
            showToast('Thành công', 'Đã hủy lần trả và tính lại công nợ', 'success');
        },
        onError: (err) => {
            showToast('Lỗi', getApiErrorMessage(err, 'Hủy lần trả'), 'error');
            if (err.response?.status === 409) setVoiding(null);
        },
    });

    const removeMutation = useMutation({
        mutationFn: (pin) => deletePayment({ id: removing._id, pin }),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ['payments', customerId] });
            setRemoving(null);
            showToast('Thành công', 'Đã xóa lần trả đã hủy khỏi nhật ký', 'success');
        },
        onError: (err) => showToast('Lỗi', getApiErrorMessage(err, 'Xóa lần trả'), 'error'),
    });

    if (!error && !payments?.length) return null;

    return (
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white" aria-label="Nhật ký trả tiền">
            <h2 className="border-b border-slate-100 p-4 font-heading font-bold text-slate-900 lg:px-5">Nhật ký trả tiền</h2>
            {error ? (
                <div className="flex flex-wrap items-center justify-between gap-3 p-4 lg:px-5">
                    <p className="text-sm text-red-700">{getApiErrorMessage(error, 'Tải nhật ký trả tiền')}</p>
                    <Button onClick={() => refetch()}>Thử lại</Button>
                </div>
            ) : (
                <ol className="divide-y divide-slate-100">
                    {payments.map((p) => (
                        <li key={p._id}>
                            <details className="group">
                                <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3 transition-colors hover:bg-slate-50 lg:px-5 [&::-webkit-details-marker]:hidden">
                                    <span className="min-w-0 flex-1">
                                        <span className={clsx('block font-semibold tabular-nums', p.voided_at ? 'text-slate-500 line-through' : 'text-slate-900')}>{payDay(p)}</span>
                                        <span className="block break-words text-[13px] text-slate-600">
                                            {p.voided_at ? `Đã hủy ${formatDate(p.voided_at)}${p.voided_by ? ` bởi ${p.voided_by}` : ''}` : `Lãi ${money(p.interest_paid)} · Gốc ${money(p.principal_paid)}`}
                                            {p.revisions?.length > 0 && ` · tính lại ${formatDate(p.revisions.at(-1).replaced_at)}`}
                                        </span>
                                        {p.note && (
                                            <span className="mt-1.5 flex w-fit max-w-full items-start gap-1.5 rounded-lg bg-amber-50 px-2 py-1 text-[13px] text-amber-900">
                                                <StickyNote size={14} className="mt-0.5 shrink-0 text-amber-600" aria-hidden />
                                                <span className="min-w-0 break-words"><span className="sr-only">Ghi chú: </span>{p.note}</span>
                                            </span>
                                        )}
                                    </span>
                                    <span className={clsx('shrink-0 font-bold tabular-nums', p.voided_at ? 'text-slate-500 line-through' : 'text-emerald-700')}>{money(p.amount)} ₫</span>
                                    <ChevronDown size={18} className="shrink-0 text-slate-400 transition-transform group-open:rotate-180" aria-hidden />
                                </summary>
                                <div className="border-t border-slate-100 bg-slate-50 px-4 py-4 lg:px-5">
                                    <PaymentAllocation payment={p} />
                                    {[...(p.revisions ?? [])].reverse().map((old) => (
                                        <details key={old.replaced_at} className="border-t border-slate-200 py-3">
                                            <summary className="cursor-pointer text-[13px] font-semibold text-blue-700">
                                                Bảng cũ trước khi tính lại {formatDate(old.replaced_at)} (do {old.cause} thay đổi)
                                            </summary>
                                            <PaymentAllocation payment={old} className="pt-3 opacity-80" />
                                        </details>
                                    ))}
                                    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-3">
                                        <p className="text-[13px] text-slate-600">{p._id} · ghi ngày {formatDate(p.created_at)}{p.created_by && ` bởi ${p.created_by}`}{p.replaces && ` · sửa lại từ ${p.replaces}`}</p>
                                        {user?.role === 'ADMIN' && p.voided_at && (
                                            <Button action="delete" onClick={() => setRemoving(p)}>Xóa khỏi nhật ký</Button>
                                        )}
                                        {user?.role === 'ADMIN' && !p.voided_at && (
                                            <div className="flex gap-2">
                                                <Button action="delete" onClick={() => setVoiding(p)}>Hủy lần trả</Button>
                                                <Button action="edit" onClick={() => setEditing(p)} />
                                            </div>
                                        )}
                                    </div>
                                </div>
                            </details>
                        </li>
                    ))}
                </ol>
            )}
            {editing && <PartialPaymentModal customerId={customerId} payment={editing} onClose={() => setEditing(null)} />}
            <DeleteConfirmationModal
                isOpen={Boolean(removing)}
                onClose={() => setRemoving(null)}
                onConfirm={(pin) => removeMutation.mutate(pin)}
                title="Xóa lần trả đã hủy"
                warningMessage={removing && `Xóa hẳn lần trả ${money(removing.amount)} ₫ ngày ${payDay(removing)} (${removing._id}) khỏi nhật ký? Lần trả này đã hủy nên công nợ không đổi. Xóa rồi không khôi phục được.`}
                isDeleting={removeMutation.isPending}
            />
            <DeleteConfirmationModal
                isOpen={Boolean(voiding)}
                onClose={() => setVoiding(null)}
                onConfirm={(pin) => voidMutation.mutate(pin)}
                title="Hủy lần trả"
                verb="hủy lần trả"
                warningMessage={voiding && `Hủy khoản trả ${money(voiding.amount)} ₫ ngày ${payDay(voiding)}? Nhật ký vẫn giữ dòng đã hủy.`}
                isDeleting={voidMutation.isPending}
                disabled={!voidPreview.isSuccess || voidPreview.isFetching}
            >
                {voidPreview.isError ? (
                    <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-sm font-medium text-red-700">{getApiErrorMessage(voidPreview.error, 'Tính lại công nợ')}</p>
                ) : voidPreview.data ? (
                    <PaymentImpact preview={voidPreview.data} />
                ) : (
                    <p className="text-center text-sm text-slate-500">Đang tính…</p>
                )}
            </DeleteConfirmationModal>
        </section>
    );
}
