import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ChevronDown, RefreshCw, StickyNote } from 'lucide-react';
import { clsx } from 'clsx';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { deletePayment, getPayments, previewRecalcPayments, previewVoidPayment, recalcPayments, voidPayment } from '../services/api';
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
    const [recalcOpen, setRecalcOpen] = useState(false);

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

    const hasActive = Boolean(payments?.some((p) => !p.voided_at));
    // Tính thử lại theo giao dịch hiện tại để biết nhật ký có còn khớp không
    const recalcPreview = useQuery({
        queryKey: ['payment-recalc-preview', customerId, payments?.length],
        queryFn: () => previewRecalcPayments(customerId),
        enabled: hasActive,
        retry: false,
        refetchOnWindowFocus: false,
    });
    const stale = recalcPreview.data?.stale;
    const isAdmin = user?.role === 'ADMIN';

    const recalcMutation = useMutation({
        mutationFn: (pin) => recalcPayments({ customer_id: customerId, token: recalcPreview.data.token, pin }),
        onSuccess: (result) => {
            queryClient.invalidateQueries();
            setRecalcOpen(false);
            showToast('Thành công', result.recalculated ? `Đã tính lại ${result.recalculated} lần trả` : 'Nhật ký đã khớp, không có gì thay đổi', 'success');
        },
        onError: (err) => {
            showToast('Lỗi', getApiErrorMessage(err, 'Tính lại nhật ký'), 'error');
            if (err.response?.status === 409) recalcPreview.refetch();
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
            <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-4 py-3 lg:px-5">
                <h2 className="font-heading font-bold text-slate-900">Nhật ký trả tiền</h2>
                {isAdmin && hasActive && (
                    <Button
                        icon={RefreshCw}
                        look={stale ? 'primary' : 'secondary'}
                        aria-label="Tính lại nhật ký trả tiền"
                        onClick={() => { recalcPreview.refetch(); setRecalcOpen(true); }}
                    >
                        Tính lại
                    </Button>
                )}
            </div>
            {stale && (
                <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-amber-100 bg-amber-50 px-4 py-3 text-sm text-amber-900 lg:px-5">
                    <AlertTriangle size={18} className="shrink-0 text-amber-600" aria-hidden />
                    <p className="min-w-0 flex-1">
                        Giao dịch đã thay đổi sau khi ghi các lần trả nên số trong nhật ký đã cũ.
                        {isAdmin ? ' Bấm Tính lại để cập nhật.' : ' Hãy nhờ quản trị viên bấm Tính lại.'}
                    </p>
                </div>
            )}
            {recalcPreview.isError && isAdmin && (
                <p role="alert" className="border-b border-red-100 bg-red-50 px-4 py-3 text-sm text-red-700 lg:px-5">{getApiErrorMessage(recalcPreview.error, 'Kiểm tra nhật ký')}</p>
            )}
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
                                                Bảng cũ trước khi tính lại {formatDate(old.replaced_at)} ({old.cause === 'recalc' ? 'bấm Tính lại' : `do ${old.cause} thay đổi`})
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
                isOpen={recalcOpen}
                onClose={() => setRecalcOpen(false)}
                onConfirm={(pin) => recalcMutation.mutate(pin)}
                title="Tính lại nhật ký trả tiền"
                verb="tính lại"
                warningMessage="Chia lại tiền của mọi lần trả theo số tiền và ngày hiện tại của các giao dịch. Bảng cũ vẫn được lưu trong từng lần trả."
                isDeleting={recalcMutation.isPending}
                disabled={!recalcPreview.isSuccess || recalcPreview.isFetching}
            >
                {recalcPreview.isError ? (
                    <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-sm font-medium text-red-700">{getApiErrorMessage(recalcPreview.error, 'Tính lại nhật ký')}</p>
                ) : recalcPreview.data && !recalcPreview.isFetching ? (
                    recalcPreview.data.stale ? <PaymentImpact preview={recalcPreview.data} /> : <p className="rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-800">Nhật ký đang khớp với giao dịch, tính lại sẽ không thay đổi gì.</p>
                ) : (
                    <p className="text-center text-sm text-slate-500">Đang tính…</p>
                )}
            </DeleteConfirmationModal>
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
