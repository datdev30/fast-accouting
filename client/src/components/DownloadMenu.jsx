import { useRef, useState } from 'react';
import { ChevronDown, Download, FileText, Image as ImageIcon, Loader2 } from 'lucide-react';
import Button from './Button';
import Popover from './Popover';

const FORMATS = [
    { value: 'pdf', label: 'PDF', hint: 'Chia trang A4, để in', icon: FileText },
    { value: 'png', label: 'Ảnh PNG', hint: 'Một ảnh liền, nét nhất', icon: ImageIcon },
    { value: 'jpeg', label: 'Ảnh JPG', hint: 'Một ảnh liền, file nhẹ', icon: ImageIcon },
];

/** Nút Tải xuống mở danh sách chọn định dạng; onSelect nhận 'pdf' | 'png' | 'jpeg'. Có tileClassName thì nút hiện dạng ô hình trên, chữ dưới. */
export default function DownloadMenu({ onSelect, loading, tileClassName }) {
    const buttonRef = useRef(null);
    const [open, setOpen] = useState(false);

    const close = () => {
        setOpen(false);
        buttonRef.current?.focus();
    };

    const trigger = {
        ref: buttonRef,
        'aria-haspopup': 'dialog',
        'aria-expanded': open,
        onClick: () => setOpen((v) => !v),
    };

    return (
        <>
            {tileClassName ? (
                <button type="button" {...trigger} disabled={loading} className={tileClassName}>
                    {loading ? <Loader2 className="animate-spin text-slate-600" /> : <Download className="text-slate-600" />}
                    Tải xuống
                </button>
            ) : (
                <Button {...trigger} icon={Download} compact loading={loading} aria-label="Tải xuống">
                    Tải xuống <ChevronDown size={14} className="inline align-[-2px] opacity-60" aria-hidden />
                </Button>
            )}
            <Popover anchorRef={buttonRef} open={open} onClose={close} title="Tải xuống" minWidth={240} className="select-menu__panel">
                {FORMATS.map(({ value, label, hint, icon }, i) => {
                    const Icon = icon;
                    return (
                        <button
                            key={value}
                            type="button"
                            autoFocus={i === 0}
                            className="select-menu__option gap-3 py-2 hover:bg-slate-50"
                            onClick={() => {
                                close();
                                onSelect(value);
                            }}
                        >
                            <Icon size={20} className="shrink-0 text-slate-500" aria-hidden />
                            <span className="min-w-0 flex-1 text-left">
                                {label}
                                <span className="block text-[13px] font-normal text-slate-500">{hint}</span>
                            </span>
                        </button>
                    );
                })}
            </Popover>
        </>
    );
}
