import { Link } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { clsx } from 'clsx';

/** Khung chung của bộ hình riêng: hai tông, mảng nhạt dùng opacity của màu chữ. */
const Glyph = ({ children }) => (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        {children}
    </svg>
);

const AddIcon = () => (
    <Glyph>
        <rect x="2.5" y="2.5" width="15" height="15" rx="4.5" fill="currentColor" fillOpacity=".25" stroke="none" />
        <path d="M10 6.2v7.6M6.2 10h7.6" strokeWidth="2.2" />
    </Glyph>
);

const EditIcon = () => (
    <Glyph>
        <path d="M12.4 3.6l3.6 3.6-8.4 8.4-4.4.8.8-4.4z" fill="currentColor" fillOpacity=".25" />
        <path d="M10.4 5.6l3.6 3.6M12 16.6h5" />
    </Glyph>
);

const DeleteIcon = () => (
    <Glyph>
        <path d="M4.8 5.8l.8 9.8c.1.8.7 1.4 1.5 1.4h5.8c.8 0 1.4-.6 1.5-1.4l.8-9.8" fill="currentColor" fillOpacity=".25" />
        <path d="M3.2 5.8h13.6M7.4 5.8V4c0-.6.4-1 1-1h3.2c.6 0 1 .4 1 1v1.8M8.4 9.2v4.4M11.6 9.2v4.4" />
    </Glyph>
);

const SaveIcon = () => (
    <Glyph>
        <path d="M5.2 3h7.5c.5 0 1 .2 1.4.6l2.3 2.3c.4.4.6.9.6 1.4v7.5c0 1.2-1 2.2-2.2 2.2H5.2C4 17 3 16 3 14.8V5.2C3 4 4 3 5.2 3z" fill="currentColor" fillOpacity=".25" />
        <path d="M7 3v3.6h5V3M6.4 17v-5.2h7.2V17" />
    </Glyph>
);

const ACTIONS = {
    add: { look: 'primary', icon: AddIcon, label: 'Thêm' },
    edit: { look: 'edit', icon: EditIcon, label: 'Sửa' },
    delete: { look: 'delete', icon: DeleteIcon, label: 'Xóa' },
    save: { look: 'primary', icon: SaveIcon, label: 'Lưu' },
    cancel: { look: 'secondary', label: 'Hủy' },
};

/**
 * Nút dùng chung của dự án.
 *
 * - action: add | edit | delete | save | cancel, tự có màu, hình và chữ.
 * - look + icon: cho các nút khác; look là primary | secondary | danger | success | edit | delete | neutral.
 * - iconOnly: chỉ hiện hình, cần aria-label. compact: ẩn chữ trên điện thoại.
 * - loading: khóa nút và thay hình bằng vòng xoay. to: hiển thị dưới dạng liên kết.
 */
export default function Button({ action, look, icon, iconOnly, compact, loading, disabled, to, className, children, ...props }) {
    const preset = ACTIONS[action] ?? {};
    const Icon = loading ? Loader2 : icon ?? preset.icon;
    const label = children ?? preset.label;
    const Tag = to ? Link : 'button';

    return (
        <Tag
            {...(to ? { to } : { type: 'button', disabled: disabled || loading })}
            {...(iconOnly && { title: props['aria-label'] ?? label, 'aria-label': label })}
            {...props}
            aria-busy={loading || undefined}
            className={clsx(iconOnly ? 'btn-icon' : 'btn', `btn-${look ?? preset.look ?? 'secondary'}`, compact && 'btn-compact', className)}
        >
            {Icon && <span className="btn__icon"><Icon className={loading ? 'animate-spin' : undefined} aria-hidden /></span>}
            {!iconOnly && <span className="btn__label">{label}</span>}
        </Tag>
    );
}
