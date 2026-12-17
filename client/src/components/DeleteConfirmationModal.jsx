import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Trash2 } from 'lucide-react';
import { clsx } from 'clsx';
import AppModal from './AppModal';
import Button from './Button';

const PIN_LENGTH = 4;

/** Ô nhập mã PIN: một input thật phủ lên các ô vẽ, nên dán, xóa và bàn phím số vẫn hoạt động bình thường. */
const PinInput = ({ inputRef, value, onChange }) => (
    <div className="group relative mx-auto w-fit">
        <div className="flex gap-3" aria-hidden>
            {Array.from({ length: PIN_LENGTH }, (_, i) => (
                <span
                    key={i}
                    className={clsx(
                        'flex h-14 w-13 items-center justify-center rounded-[0.75rem] border-[1.5px] transition-colors',
                        i < value.length ? 'border-ink bg-white' : 'border-slate-200 bg-slate-50',
                        i === Math.min(value.length, PIN_LENGTH - 1) && 'group-focus-within:border-blue-600 group-focus-within:bg-white group-focus-within:ring-4 group-focus-within:ring-blue-500/15'
                    )}
                >
                    {i < value.length && <span className="h-3 w-3 rounded-full bg-ink" />}
                </span>
            ))}
        </div>
        <input
            ref={inputRef}
            id="confirm-pin"
            type="password"
            required
            inputMode="numeric"
            autoComplete="off"
            maxLength={PIN_LENGTH}
            className="absolute inset-0 h-full w-full cursor-pointer text-base opacity-0"
            value={value}
            onChange={(e) => onChange(e.target.value.replace(/\D/g, ''))}
        />
    </div>
);

/** Phần thân chỉ được mount khi hộp mở, nên mã PIN đã gõ tự mất khi đóng. */
const DeleteBody = ({ onClose, onConfirm, warningMessage, isDeleting = false, disabled, verb, items, children }) => {
    const [pin, setPin] = useState('');
    const [wasDeleting, setWasDeleting] = useState(isDeleting);
    const pinInputRef = useRef(null);

    // Hộp còn mở sau khi gửi nghĩa là chưa xóa được, thường do sai PIN: xóa trắng để nhập lại
    if (isDeleting !== wasDeleting) {
        setWasDeleting(isDeleting);
        if (!isDeleting) setPin('');
    }

    // Chờ AppModal đặt focus xong. Có bảng cần đọc trước thì không bật bàn phím che mất
    const hasPreview = Boolean(children);
    useEffect(() => {
        if (hasPreview || isDeleting) return undefined;
        const id = setTimeout(() => pinInputRef.current?.focus(), 120);
        return () => clearTimeout(id);
    }, [hasPreview, isDeleting]);

    const isReady = pin.length === PIN_LENGTH && !disabled && !isDeleting;
    const handleSubmit = (e) => {
        e.preventDefault();
        if (isReady) onConfirm(pin);
    };

    return (
        <form onSubmit={handleSubmit} className="space-y-5">
            <p id="delete-modal-description" className="text-[15px] leading-relaxed text-slate-600">
                {warningMessage || 'Không thể khôi phục sau khi xóa.'}
            </p>

            {items?.length > 0 && (
                <ul className="max-h-44 divide-y divide-slate-100 overflow-y-auto overscroll-contain rounded-2xl bg-slate-50 px-4 text-sm" tabIndex={0} aria-label="Danh sách sẽ xóa">
                    {items.map(({ id, title, note, value }) => (
                        <li key={id} className="flex items-center justify-between gap-3 py-2.5">
                            <span className="min-w-0">
                                <span className="block truncate font-semibold text-slate-900">{title}</span>
                                <span className="block text-xs text-slate-500">{note}</span>
                            </span>
                            <span className="shrink-0 font-semibold tabular-nums text-slate-800">{value}</span>
                        </li>
                    ))}
                </ul>
            )}
            {children}

            <div className="space-y-3 text-center">
                <label htmlFor="confirm-pin" className="block text-sm font-semibold text-slate-800">Nhập mã PIN để xác nhận</label>
                <PinInput inputRef={pinInputRef} value={pin} onChange={setPin} />
            </div>

            <div className="grid grid-cols-2 gap-2 pt-1">
                <Button onClick={onClose}>Đóng</Button>
                <Button type="submit" action={verb === 'xóa' ? 'delete' : undefined} look="danger" loading={isDeleting} disabled={!isReady}>
                    {isDeleting ? 'Đang xử lý…' : verb[0].toUpperCase() + verb.slice(1)}
                </Button>
            </div>
        </form>
    );
};

/**
 * Hộp xác nhận bằng mã PIN, dùng cho mọi thao tác xóa và khôi phục.
 *
 * - verb: chữ trên nút xác nhận.
 * - items: [{ id, title, note, value }], các mục sẽ bị xóa.
 * - children: nội dung cần đọc trước khi nhập PIN, hộp sẽ rộng hơn.
 */
const DeleteConfirmationModal = ({ isOpen, onClose, title, verb = 'xóa', children, ...body }) => {
    const Icon = verb === 'xóa' ? Trash2 : AlertTriangle;
    return (
        <AppModal
            isOpen={isOpen}
            onClose={onClose}
            size={children ? 'xl' : 'md'}
            /* Bật lên trên modal sửa/chi tiết đang mở */
            z={60}
            title={title || 'Xác nhận xóa'}
            icon={(
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-red-50 text-red-600">
                    <Icon size={20} aria-hidden />
                </span>
            )}
            className="[&_.modal-header]:border-0 [&_.modal-header]:pb-0"
            describedById="delete-modal-description"
        >
            <DeleteBody onClose={onClose} verb={verb} {...body}>{children}</DeleteBody>
        </AppModal>
    );
};

export default DeleteConfirmationModal;
