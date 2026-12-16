import React, { useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { clsx } from 'clsx';
import Popover from './Popover';

/**
 * Nút mở danh sách ô tick.
 *
 * - items: [{ id, label, swatch }], swatch là lớp màu nền của ô mẫu (tùy chọn).
 * - checked: các id đang chọn. minChecked: số mục ít nhất phải giữ lại.
 */
export default function ChecklistMenu({ icon, label, title, items, checked, onChange, minChecked = 0, className }) {
    const Icon = icon;
    const [open, setOpen] = useState(false);
    const anchorRef = useRef(null);
    const triggerRef = useRef(null);

    const close = () => {
        setOpen(false);
        triggerRef.current?.focus();
    };

    return (
        <div ref={anchorRef} className={clsx('shrink-0', className)}>
            <button ref={triggerRef} type="button" className="chip" onClick={() => setOpen((v) => !v)} aria-haspopup="dialog" aria-expanded={open}>
                <Icon size={14} className="shrink-0" aria-hidden />
                {label}
                <ChevronDown size={14} className="shrink-0 opacity-60" aria-hidden />
            </button>
            <Popover anchorRef={anchorRef} open={open} onClose={close} title={title} minWidth={220}>
                <div role="group" aria-label={title}>
                    {items.map((item) => {
                        const isChecked = checked.includes(item.id);
                        return (
                            <label key={item.id} className="checkbox-field">
                                <input
                                    type="checkbox"
                                    className="checkbox"
                                    checked={isChecked}
                                    disabled={isChecked && checked.length <= minChecked}
                                    onChange={() => onChange(isChecked ? checked.filter((id) => id !== item.id) : [...checked, item.id])}
                                />
                                {item.label}
                                {item.swatch && <span className={clsx('ml-auto h-4 w-8 rounded', item.swatch)} aria-hidden />}
                            </label>
                        );
                    })}
                </div>
            </Popover>
        </div>
    );
}
