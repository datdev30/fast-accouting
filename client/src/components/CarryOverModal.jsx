import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { RefreshCw, Search } from 'lucide-react';
import { carryOverTransactions, getCarryOver } from '../services/api';
import { useToast } from '../context/ToastContext';
import { getApiErrorMessage } from '../utils/errorMessage';
import AppModal from './AppModal';
import Avatar from './Avatar';
import Button from './Button';

const money = (n) => Number(n).toLocaleString('vi-VN');
const plain = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase();

/** Chọn khách để sao chép các khoản chưa trả của năm trước sang năm đang làm việc. */
export default function CarryOverModal({ onClose }) {
    const { showToast } = useToast();
    const queryClient = useQueryClient();
    const [excluded, setExcluded] = useState(() => new Set());
    const [search, setSearch] = useState('');
    const { data, isLoading, error } = useQuery({ queryKey: ['carry-over'], queryFn: getCarryOver, gcTime: 0, refetchOnWindowFocus: false });

    const customers = data?.customers ?? [];
    const chosen = customers.filter((c) => !excluded.has(c.id));
    const shown = customers.filter((c) => plain(c.name).includes(plain(search.trim())));
    const count = chosen.reduce((sum, c) => sum + c.count, 0);
    const total = chosen.reduce((sum, c) => sum + c.total, 0);
    const allShown = shown.length > 0 && shown.every((c) => !excluded.has(c.id));

    const carryOver = useMutation({
        mutationFn: () => carryOverTransactions(data.to_year, chosen.map((c) => c.id)),
        onSuccess: (res) => {
            queryClient.invalidateQueries();
            showToast('Thành công', `Đã đồng bộ ${res.count} giao dịch của ${res.customer_count} khách sang năm ${data.to_year}`, 'success');
            onClose();
        },
        onError: (err) => {
            queryClient.invalidateQueries({ queryKey: ['carry-over'] });
            showToast('Lỗi', getApiErrorMessage(err, 'Đồng bộ giao dịch'), 'error', 6000);
        },
    });

    const toggle = (rows, include) => setExcluded((prev) => {
        const next = new Set(prev);
        rows.forEach((c) => (include ? next.delete(c.id) : next.add(c.id)));
        return next;
    });

    return (
        <AppModal
            isOpen
            onClose={onClose}
            size="2xl"
            title={data ? `Đồng bộ từ năm ${data.from_year} sang ${data.to_year}` : 'Đồng bộ từ năm trước'}
            footer={customers.length > 0 && (
                <div className="space-y-3">
                    <p className="flex items-baseline justify-between gap-3 text-sm text-slate-600" aria-live="polite">
                        <span>{chosen.length} khách, {count} giao dịch</span>
                        <span className="text-base font-bold tabular-nums text-blue-700">{money(total)} ₫</span>
                    </p>
                    <div className="modal-actions">
                        <Button action="cancel" onClick={onClose} />
                        <Button look="primary" icon={RefreshCw} loading={carryOver.isPending} disabled={count === 0} onClick={() => carryOver.mutate()}>
                            {carryOver.isPending ? 'Đang đồng bộ…' : 'Đồng bộ'}
                        </Button>
                    </div>
                </div>
            )}
        >
            {isLoading ? (
                <p className="py-10 text-center text-sm text-slate-500" role="status">Đang tìm khoản chưa trả…</p>
            ) : error ? (
                <p className="py-10 text-center text-sm text-red-700" role="alert">{getApiErrorMessage(error, 'Tải danh sách đồng bộ')}</p>
            ) : customers.length === 0 ? (
                <div className="py-10 text-center">
                    <p className="font-semibold text-slate-900">Không có khoản nào cần đồng bộ</p>
                    <p className="mt-1 text-sm text-slate-500">
                        {data.copied_count > 0
                            ? `Cả ${data.copied_count} khoản chưa trả của năm ${data.from_year} đã có ở năm ${data.to_year}.`
                            : `Năm ${data.from_year} không có khoản chưa trả.`}
                    </p>
                </div>
            ) : (
                <div className="space-y-4">
                    <p className="text-sm text-slate-600">
                        Mỗi khoản chưa trả được tạo một bản sao ở năm {data.to_year}, giữ nguyên ngày vay, lãi suất và số đã trả một phần. Khoản gốc ở năm {data.from_year} không đổi.
                        {data.copied_count > 0 && ` Bỏ qua ${data.copied_count} khoản đã đồng bộ trước đó.`}
                    </p>
                    <div className="relative">
                        <Search size={18} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden />
                        <input type="search" className="input input-icon" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Tìm khách hàng" aria-label="Tìm khách hàng" />
                    </div>
                    <div className="overflow-hidden rounded-xl border border-slate-200">
                        <label className="flex min-h-[var(--tap-min)] cursor-pointer items-center gap-3 border-b border-slate-200 bg-slate-50 px-3 text-sm font-semibold text-slate-700">
                            <input type="checkbox" className="h-5 w-5 shrink-0 accent-blue-700" checked={allShown} onChange={(e) => toggle(shown, e.target.checked)} />
                            {search.trim() ? `Chọn ${shown.length} khách tìm thấy` : `Tất cả ${customers.length} khách`}
                        </label>
                        <ul className="divide-y divide-slate-100">
                            {shown.map((c) => (
                                <li key={c.id}>
                                    <label className="flex cursor-pointer items-center gap-3 px-3 py-2.5 transition-colors hover:bg-slate-50">
                                        <input type="checkbox" className="h-5 w-5 shrink-0 accent-blue-700" checked={!excluded.has(c.id)} onChange={(e) => toggle([c], e.target.checked)} />
                                        <Avatar name={c.name} />
                                        <span className="min-w-0 flex-1">
                                            <span className="block truncate font-semibold text-slate-900">{c.name}</span>
                                            <span className="block text-xs text-slate-500">{c.count} khoản chưa trả</span>
                                        </span>
                                        <span className="shrink-0 font-semibold tabular-nums text-slate-900">{money(c.total)}</span>
                                    </label>
                                </li>
                            ))}
                        </ul>
                        {shown.length === 0 && <p className="px-3 py-6 text-center text-sm text-slate-500">Không tìm thấy khách hàng</p>}
                    </div>
                </div>
            )}
        </AppModal>
    );
}
