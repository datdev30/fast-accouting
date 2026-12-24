import { Fragment, useMemo, useRef, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ArrowRight, Banknote, Check, ChevronLeft, ChevronRight, Download, History, LogIn, LogOut, MonitorSmartphone, Pencil, Plus, Trash2, X } from 'lucide-react';
import { clsx } from 'clsx';
import { Link, Navigate } from 'react-router-dom';
import AppModal from '../components/AppModal';
import Avatar from '../components/Avatar';
import DateRangeFilter from '../components/DateRangeFilter';
import EmptyState from '../components/EmptyState';
import { ErrorStates } from '../components/ErrorState';
import SelectMenu from '../components/SelectMenu';
import { SkeletonTable } from '../components/SkeletonLoader';
import { useAuth } from '../context/AuthContext';
import { getAuditLog, getAuditLogs, getCustomers } from '../services/api';
import { auditContent, auditTime, deviceName, groupByDay, splitSubject } from '../utils/auditLog';
import { todayYmd, toDisplayDate } from '../utils/dateUtils';

const PAGE_SIZE = 50;
const NO_FILTER = { username: '', action: '', from: '', to: '', failed: false };

/** Biểu tượng và màu theo loại thao tác; mẫu khớp đầu tiên được dùng. */
const KINDS = [
    [/^Đăng nhập/, LogIn, 'bg-blue-50 text-blue-700'],
    [/^Đăng xuất/, LogOut, 'bg-slate-100 text-slate-600'],
    [/^(Xóa|Hủy)/, Trash2, 'bg-red-50 text-red-700'],
    [/trả tiền|Tất toán/, Banknote, 'bg-emerald-50 text-emerald-700'],
    [/^(Xuất|Tải file)/, Download, 'bg-violet-50 text-violet-700'],
    [/^(Sửa|Đổi|Lưu)/, Pencil, 'bg-amber-50 text-amber-800'],
    [/^(Thêm|Tạo|Tải ảnh)/, Plus, 'bg-sky-50 text-sky-700'],
];

function ActionIcon({ action, className = 'h-8 w-8 rounded-lg', size = 16 }) {
    const [, Icon, tone] = KINDS.find(([pattern]) => pattern.test(action)) ?? [null, History, 'bg-slate-100 text-slate-600'];
    return <span className={clsx('flex shrink-0 items-center justify-center', tone, className)} aria-hidden><Icon size={size} /></span>;
}

function ResultBadge({ ok }) {
    return (
        <span className={clsx('inline-flex shrink-0 whitespace-nowrap rounded-full px-2 py-1 text-[13px] font-semibold', ok ? 'bg-emerald-50 text-emerald-700' : 'bg-red-100 text-red-700')}>
            {ok ? 'Thành công' : 'Bị từ chối'}
        </span>
    );
}

const dayLabel = (day) => (day === toDisplayDate(todayYmd()) ? `Hôm nay · ${day}` : day);

/** Đối tượng của thao tác: phần dễ đọc ở trên, mã và lý do bị từ chối ở dưới. */
function Subject({ log, customerNames }) {
    const { code, text } = splitSubject(log.subject, customerNames);
    if (!code && !text && !log.error) return <span className="text-slate-400">—</span>;
    return (
        <>
            <span className="block break-words font-medium text-slate-900">{text || code}</span>
            {text && code && <span className="block font-mono text-xs text-slate-500">{code}</span>}
            {log.error && <span className="mt-0.5 block break-words text-[13px] text-red-700">{String(log.error)}</span>}
        </>
    );
}

/** Một dòng nhãn bên trái, giá trị bên phải; trường đã sửa hiện giá trị cũ rồi tới giá trị mới. */
function FieldRow({ field }) {
    return (
        <div className="flex justify-between gap-4">
            <dt className="shrink-0 text-slate-500">{field.label}</dt>
            <dd className="min-w-0 whitespace-pre-line text-right font-semibold text-slate-900 [overflow-wrap:anywhere]">
                {field.before !== undefined && (
                    <>
                        <span className="font-normal text-slate-500 line-through"><span className="sr-only">Trước: </span>{field.before || 'Trống'}</span>
                        <ArrowRight size={14} className="mx-1.5 inline text-slate-400" aria-hidden />
                        <span className="sr-only">Sau: </span>
                    </>
                )}
                {field.after || 'Trống'}
            </dd>
        </div>
    );
}

function AuditDetail({ log, customerNames, onClose }) {
    const { data, error, refetch } = useQuery({ queryKey: ['audit-log', log._id], queryFn: () => getAuditLog(log._id), staleTime: Infinity });
    const { fields, removed, edited } = auditContent(data, customerNames);
    const { day, time } = auditTime(log.at);
    const { code, text } = splitSubject(log.subject, customerNames);
    const customerId = customerNames.has(code) ? code : null;
    const local = ['::1', '127.0.0.1'].includes(log.ip);

    return (
        <AppModal isOpen onClose={onClose} title="Chi tiết thao tác" size="md" bodyClassName="!p-0">
            <div className={clsx('px-5 py-6 text-center', log.ok ? 'bg-slate-50 text-ink' : 'bg-red-50 text-red-900')}>
                <p className={clsx('inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1 text-[13px] font-semibold', log.ok ? 'text-emerald-700' : 'text-red-700')}>
                    {log.ok ? <Check size={14} aria-hidden /> : <X size={14} aria-hidden />}
                    {log.ok ? 'Thành công' : 'Bị từ chối'}
                </p>
                <p className="mt-3 font-heading text-2xl font-bold [overflow-wrap:anywhere]">{log.action}</p>
                {(text || code) && <p className="mt-1 font-medium [overflow-wrap:anywhere]">{[text, code].filter(Boolean).join(' · ')}</p>}
                <p className={clsx('mt-1.5 text-sm tabular-nums', log.ok ? 'text-slate-500' : 'text-red-800')}>{time} · {day}</p>
                {log.error && <p className="mt-3 rounded-xl bg-white px-3 py-2 text-sm font-semibold text-red-700 [overflow-wrap:anywhere]">{String(log.error)}</p>}
            </div>

            {error ? <div className="p-5"><ErrorStates.Network onRetry={refetch} error={error} /></div> : !data ? <div className="p-5"><SkeletonTable rows={3} columns={2} /></div> : (
                <>
                    {(fields.length > 0 || edited) && (
                        <div className="border-b border-slate-100 px-5 py-4">
                            <p className="mb-2 text-[13px] font-semibold text-slate-700">{edited ? 'Đã thay đổi' : 'Nội dung'}</p>
                            {fields.length > 0
                                ? <dl className="space-y-2 text-sm tabular-nums">{fields.map((field) => <FieldRow key={field.key} field={field} />)}</dl>
                                : <p className="text-sm text-slate-500">Bấm lưu nhưng không đổi thông tin nào</p>}
                        </div>
                    )}
                    {removed.length > 0 && (
                        <div className="border-b border-slate-100 px-5 py-4">
                            <p className="mb-2 text-[13px] font-semibold text-slate-700">{removed.length} giao dịch {log.action.startsWith('Xóa') ? 'đã xóa' : 'liên quan'}</p>
                            <ul className="max-h-60 divide-y divide-slate-100 overflow-y-auto text-sm">
                                {removed.map((row) => (
                                    <li key={row.id} className="flex justify-between gap-4 py-2">
                                        <span className="min-w-0">
                                            <span className="block break-words font-medium text-slate-900">{row.title}</span>
                                            <span className="text-[13px] text-slate-500">{row.note}</span>
                                        </span>
                                        <span className="shrink-0 font-semibold tabular-nums">{row.value}</span>
                                    </li>
                                ))}
                            </ul>
                        </div>
                    )}
                </>
            )}

            <div className="flex items-center gap-3 px-5 py-4">
                <Avatar name={log.username ?? '?'} className="h-11 w-11 rounded-full text-sm" />
                <span className="min-w-0 flex-1">
                    <span className="block break-words font-semibold text-slate-900">{log.username ?? 'Không rõ người dùng'}</span>
                    <span className="block break-words text-[13px] text-slate-500" title={log.user_agent ?? undefined}>
                        {deviceName(log.user_agent)}{log.ip && ` · ${local ? 'Chạy trên máy này' : log.ip}`}
                    </span>
                </span>
                {customerId && (
                    <Link to={`/customers/${customerId}/debt`} className="flex min-h-[var(--tap-min)] shrink-0 items-center gap-0.5 text-[13px] font-semibold text-blue-700">
                        Xem công nợ <ChevronRight size={16} aria-hidden />
                    </Link>
                )}
            </div>

            {data && (data.before || data.request || data.result) && (
                <details className="border-t border-slate-100">
                    <summary className="cursor-pointer px-5 py-3 text-[13px] font-medium text-slate-500">Dữ liệu gốc</summary>
                    <pre className="max-h-72 overflow-auto bg-slate-50 px-5 py-4 text-xs leading-relaxed text-slate-700">
                        {JSON.stringify({ gui_len: data.request, truoc_do: data.before, ket_qua: data.result }, null, 2)}
                    </pre>
                </details>
            )}
        </AppModal>
    );
}

/** Màn hình để quản trị viên theo dõi ai đã làm gì, lúc nào. */
export default function AuditLog() {
    const { user } = useAuth();
    const isAdmin = user?.role === 'ADMIN';
    const [filter, setFilter] = useState(NO_FILTER);
    const [page, setPage] = useState(1);
    const [selected, setSelected] = useState(null);
    const listRef = useRef(null);

    const { data, isLoading, isFetching, error, refetch } = useQuery({
        queryKey: ['audit-logs', filter, page],
        queryFn: () => getAuditLogs({ ...filter, page }),
        enabled: isAdmin,
        placeholderData: keepPreviousData,
        staleTime: 0,
    });
    const { data: customers } = useQuery({ queryKey: ['customers'], queryFn: getCustomers, enabled: isAdmin });
    const customerNames = useMemo(() => new Map((customers ?? []).map((c) => [c.id, c.name])), [customers]);
    const groups = useMemo(() => groupByDay(data?.items ?? []), [data]);

    if (!isAdmin) return <Navigate to="/overview" replace />;

    const change = (part) => {
        setFilter((current) => ({ ...current, ...part }));
        setPage(1);
    };
    const goToPage = (next) => {
        setPage(next);
        listRef.current?.scrollIntoView({ block: 'start', behavior: 'instant' });
    };
    const filtered = Object.values(filter).some(Boolean);
    const options = (names) => [{ value: '', label: 'Tất cả' }, ...(names ?? []).map((name) => ({ value: name, label: name }))];
    const openOnKey = (log) => (e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        setSelected(log);
    };

    return (
        <div className="space-y-4 lg:space-y-6">
            <div className="space-y-3">
                <h1 className="font-heading text-xl font-bold text-slate-900 md:text-2xl">Nhật ký thao tác</h1>
                <div className="-my-1.5 flex gap-2 overflow-x-auto py-1.5" role="group" aria-label="Bộ lọc" style={{ scrollbarWidth: 'none' }}>
                    <DateRangeFilter startDate={filter.from} endDate={filter.to} onChange={(from, to) => change({ from, to })} />
                    <SelectMenu className="shrink-0" chip="Người dùng" value={filter.username} onChange={(username) => change({ username })} options={options(data?.usernames)} />
                    <SelectMenu className="shrink-0" chip="Thao tác" value={filter.action} onChange={(action) => change({ action })} options={options(data?.actions)} />
                    <button type="button" className="chip" aria-pressed={filter.failed} onClick={() => change({ failed: !filter.failed })}>Bị từ chối</button>
                </div>
            </div>

            <div ref={listRef} className={clsx('card scroll-mt-4 overflow-hidden transition-opacity', isFetching && !isLoading && 'opacity-70')}>
                {error ? (
                    <div className="p-4 sm:p-6"><ErrorStates.Network onRetry={refetch} error={error} showDetails /></div>
                ) : isLoading ? (
                    <SkeletonTable rows={8} columns={6} />
                ) : data.total === 0 ? (
                    <EmptyState
                        icon={History}
                        title={filtered ? 'Không có thao tác nào khớp bộ lọc' : 'Chưa có thao tác nào'}
                        action={filtered ? () => change(NO_FILTER) : undefined}
                        actionLabel="Bỏ lọc"
                    />
                ) : (
                    <>
                        {/* Điện thoại 1 cột, tablet 2 cột; bảng từ xl như màn Giao dịch */}
                        <div className="space-y-2.5 bg-slate-50 p-3 md:grid md:grid-cols-2 md:gap-3 md:space-y-0 xl:hidden">
                            {groups.map((group) => (
                                <Fragment key={group.day}>
                                    <h2 className="pt-1 text-[13px] font-semibold text-slate-600 md:col-span-2">{dayLabel(group.day)}</h2>
                                    {group.items.map((log) => (
                                        <div
                                            key={log._id}
                                            role="button"
                                            tabIndex={0}
                                            onClick={() => setSelected(log)}
                                            onKeyDown={openOnKey(log)}
                                            className={clsx('cursor-pointer space-y-2.5 rounded-2xl border p-3.5 transition-colors active:bg-slate-50', log.ok ? 'border-slate-200 bg-white' : 'border-red-200 bg-red-50/60')}
                                        >
                                            <div className="flex items-start gap-3">
                                                <ActionIcon action={log.action} className="h-10 w-10 rounded-full" size={18} />
                                                <div className="min-w-0 flex-1">
                                                    <p className="break-words font-semibold text-slate-900">{log.action}</p>
                                                    <p className="text-xs tabular-nums text-slate-500">{auditTime(log.at).time} · {log.username ?? 'Không rõ'}</p>
                                                </div>
                                                <ResultBadge ok={log.ok} />
                                            </div>
                                            {(log.subject || log.error) && <div className="text-sm"><Subject log={log} customerNames={customerNames} /></div>}
                                        </div>
                                    ))}
                                </Fragment>
                            ))}
                        </div>

                        <div className="hidden overflow-x-auto xl:block">
                            <table className="table w-full text-sm">
                                <caption className="sr-only">Nhật ký thao tác, mới nhất ở trên</caption>
                                <thead className="table-head">
                                    <tr>
                                        {['Giờ', 'Người dùng', 'Thao tác', 'Đối tượng', 'Thiết bị'].map((header) => <th key={header} scope="col" className="table-th whitespace-nowrap text-left">{header}</th>)}
                                        <th scope="col" className="table-th whitespace-nowrap text-center">Kết quả</th>
                                    </tr>
                                </thead>
                                {groups.map((group) => (
                                    <tbody key={group.day} className="divide-y divide-slate-100">
                                        <tr className="bg-slate-50">
                                            <th scope="rowgroup" colSpan={6} className="px-4 py-2 text-left text-[13px] font-semibold tabular-nums text-slate-600">{dayLabel(group.day)}</th>
                                        </tr>
                                        {group.items.map((log) => (
                                            <tr
                                                key={log._id}
                                                tabIndex={0}
                                                onClick={() => setSelected(log)}
                                                onKeyDown={openOnKey(log)}
                                                className={clsx(
                                                    'table-row cursor-pointer border-l-4 transition-colors',
                                                    selected?._id === log._id ? 'border-l-blue-600 !bg-blue-50/70' : 'border-l-transparent hover:bg-slate-50/90',
                                                    !log.ok && selected?._id !== log._id && '!bg-red-50/60'
                                                )}
                                            >
                                                <td className="table-td whitespace-nowrap font-mono tabular-nums">{auditTime(log.at).time}</td>
                                                <td className="table-td">
                                                    <span className="flex items-center gap-2.5">
                                                        <Avatar name={log.username ?? '?'} className="h-8 w-8 rounded-full text-[11px]" />
                                                        <span className="max-w-40 truncate font-semibold text-slate-900" title={log.username ?? undefined}>{log.username ?? 'Không rõ'}</span>
                                                    </span>
                                                </td>
                                                <td className="table-td">
                                                    <span className="flex items-center gap-2.5 whitespace-nowrap font-medium text-slate-900"><ActionIcon action={log.action} />{log.action}</span>
                                                </td>
                                                <td className="table-td w-full"><Subject log={log} customerNames={customerNames} /></td>
                                                <td className="table-td whitespace-nowrap text-slate-500">
                                                    <span className="inline-flex items-center gap-1.5" title={log.ip ?? undefined}><MonitorSmartphone size={14} aria-hidden />{deviceName(log.user_agent)}</span>
                                                </td>
                                                <td className="table-td text-center"><ResultBadge ok={log.ok} /></td>
                                            </tr>
                                        ))}
                                    </tbody>
                                ))}
                            </table>
                        </div>

                        <div className="flex items-center justify-between gap-3 border-t border-slate-100 bg-slate-50/60 px-3 py-2 sm:px-4">
                            <p className="text-xs tabular-nums text-slate-600 sm:text-sm">
                                <span className="font-medium text-slate-800">{(data.page - 1) * PAGE_SIZE + 1}–{(data.page - 1) * PAGE_SIZE + data.items.length}</span>
                                <span className="text-slate-400"> / </span>
                                {data.total.toLocaleString('vi-VN')} thao tác
                            </p>
                            <div className="flex items-center gap-1">
                                <button type="button" className="icon-btn border border-slate-200 bg-white" disabled={page <= 1} onClick={() => goToPage(page - 1)} aria-label="Trang trước"><ChevronLeft size={18} /></button>
                                <span className="min-w-[3rem] text-center text-xs font-semibold tabular-nums text-slate-700 sm:text-sm">{data.page}/{data.pages}</span>
                                <button type="button" className="icon-btn border border-slate-200 bg-white" disabled={page >= data.pages} onClick={() => goToPage(page + 1)} aria-label="Trang sau"><ChevronRight size={18} /></button>
                            </div>
                        </div>
                    </>
                )}
            </div>

            {selected && <AuditDetail log={selected} customerNames={customerNames} onClose={() => setSelected(null)} />}
        </div>
    );
}
