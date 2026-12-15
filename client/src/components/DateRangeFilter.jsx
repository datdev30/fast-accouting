import React, { useEffect, useId, useRef, useState } from 'react';
import { Calendar, ChevronDown, X } from 'lucide-react';
import { clsx } from 'clsx';
import Popover from './Popover';
import DateInput from './DateInput';
import { useWorkingYear } from '../context/WorkingYearContext';
import Button from './Button';
import { todayYmd } from '../utils/dateUtils';

const toYMD = (d) => {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
};

function buildPresets(year) {
    const now = new Date(`${todayYmd()}T00:00`);
    const y = now.getFullYear();
    const m = now.getMonth();
    const today = toYMD(now);
    const all = { key: 'all', label: 'Tất cả thời gian', start: '', end: '' };
    const wholeYear = { key: 'year', label: `Năm ${year}`, start: `${year}-01-01`, end: `${year}-12-31` };
    // Dữ liệu chỉ thuộc năm làm việc: mốc theo ngày hôm nay sẽ luôn rỗng nếu đang xem năm khác.
    if (year && Number(year) !== y) return [all, wholeYear];
    return [
        all,
        { key: 'today', label: 'Hôm nay', start: today, end: today },
        { key: '7d', label: '7 ngày qua', start: toYMD(new Date(y, m, now.getDate() - 6)), end: today },
        { key: 'month', label: 'Tháng này', start: toYMD(new Date(y, m, 1)), end: toYMD(new Date(y, m + 1, 0)) },
        { key: 'lastMonth', label: 'Tháng trước', start: toYMD(new Date(y, m - 1, 1)), end: toYMD(new Date(y, m, 0)) },
        wholeYear,
    ];
}

/** yyyy-mm-dd → dd/mm, kèm /yyyy khi cần */
function short(ymd, withYear) {
    const [y, m, d] = ymd.split('-');
    return withYear ? `${d}/${m}/${y}` : `${d}/${m}`;
}

function rangeLabel(start, end) {
    if (!start && !end) return 'Thời gian';
    if (start && !end) return `Từ ${short(start, true)}`;
    if (!start && end) return `Đến ${short(end, true)}`;
    if (start === end) return short(start, true);
    const sameYear = start.slice(0, 4) === end.slice(0, 4);
    return `${short(start, !sameYear)} – ${short(end, true)}`;
}

/**
 * Bộ lọc khoảng ngày gọn: một pill hiển thị khoảng đang lọc, bấm mở popover
 * (bottom sheet dưới 640px) gồm các mốc nhanh và ô từ/đến tùy chọn.
 *
 * @param {string} startDate yyyy-mm-dd hoặc ''
 * @param {string} endDate yyyy-mm-dd hoặc ''
 * @param {(start: string, end: string) => void} onChange
 */
export default function DateRangeFilter({ startDate, endDate, onChange, className }) {
    const { year } = useWorkingYear();
    const [open, setOpen] = useState(false);
    const anchorRef = useRef(null);
    const triggerRef = useRef(null);
    const panelRef = useRef(null);
    const id = useId();
    const active = Boolean(startDate || endDate);
    const presets = buildPresets(year);
    const label = rangeLabel(startDate, endDate);

    useEffect(() => {
        if (open) panelRef.current?.querySelector('button')?.focus();
    }, [open]);

    const close = () => {
        setOpen(false);
        triggerRef.current?.focus();
    };

    const apply = (start, end) => onChange(start, end);

    return (
        <div ref={anchorRef} className={clsx('flex shrink-0 items-center', className)}>
            <button
                ref={triggerRef}
                type="button"
                onClick={() => setOpen((v) => !v)}
                aria-haspopup="dialog"
                aria-expanded={open}
                aria-label={`Lọc theo ngày: ${label}`}
                className={clsx(
                    'chip',
                    active && 'rounded-r-none border-r-0 border-blue-200 bg-blue-50 text-blue-700'
                )}
            >
                <Calendar size={14} className="shrink-0" aria-hidden />
                <span>{label}</span>
                <ChevronDown size={14} className="shrink-0 opacity-60" aria-hidden />
            </button>
            {active && (
                <button
                    type="button"
                    onClick={() => apply('', '')}
                    aria-label="Xóa lọc ngày"
                    className="chip !min-h-[36px] rounded-l-none border-l-0 border-blue-200 bg-blue-50 px-2 text-blue-700 hover:text-red-600"
                >
                    <X size={14} aria-hidden />
                </button>
            )}

            <Popover anchorRef={anchorRef} open={open} onClose={close} title="Lọc theo ngày" minWidth={320}>
                <div ref={panelRef} className="space-y-4">
                    <div className="grid grid-cols-2 gap-2" role="group" aria-label="Khoảng ngày nhanh">
                        {presets.map((p) => {
                            const selected = p.start === (startDate || '') && p.end === (endDate || '');
                            return (
                                <button
                                    key={p.key}
                                    type="button"
                                    aria-pressed={selected}
                                    onClick={() => {
                                        apply(p.start, p.end);
                                        close();
                                    }}
                                    className="chip"
                                >
                                    {p.label}
                                </button>
                            );
                        })}
                    </div>

                    <div className="border-t border-slate-100 pt-3" role="group" aria-labelledby={`${id}-custom`}>
                        <p id={`${id}-custom`} className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Tùy chọn</p>
                        <div className="grid grid-cols-2 gap-2">
                            {[
                                ['start', 'Từ ngày', startDate, (v) => apply(v, v && endDate && v > endDate ? '' : endDate)],
                                ['end', 'Đến ngày', endDate, (v) => apply(v && startDate && v < startDate ? '' : startDate, v)],
                            ].map(([key, text, value, set]) => (
                                <div key={key} className="min-w-0">
                                    <label htmlFor={`${id}-${key}`} className="mb-1 block text-xs font-medium text-slate-500">{text}</label>
                                    <DateInput id={`${id}-${key}`} value={value} onChange={(e) => set(e.target.value)} />
                                </div>
                            ))}
                        </div>
                    </div>

                    <div className="flex gap-2">
                        <Button onClick={() => apply('', '')} disabled={!active} className="flex-1">Xóa lọc</Button>
                        <Button look="primary" onClick={close} className="flex-1">Xong</Button>
                    </div>
                </div>
            </Popover>
        </div>
    );
}
