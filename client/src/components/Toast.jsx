import React, { useEffect, useState } from 'react';
import { X, CheckCircle, AlertCircle, Info } from 'lucide-react';
import { clsx } from 'clsx';

export default function Toast({ toast, onClose }) {
    const [isVisible, setIsVisible] = useState(false);
    const [shownToast, setShownToast] = useState(toast);

    if (toast !== shownToast) {
        setShownToast(toast);
        setIsVisible(false);
    }

    useEffect(() => {
        if (!toast) return undefined;
        // Small delay to allow render before animation starts
        const frame = requestAnimationFrame(() => setIsVisible(true));
        return () => cancelAnimationFrame(frame);
    }, [toast]);

    if (!toast) return null;

    const bgColors = {
        success: 'bg-white border-emerald-100',
        error: 'bg-white border-red-100',
        info: 'bg-white border-blue-100',
        warning: 'bg-white border-amber-100',
    };

    const iconColors = {
        success: 'text-emerald-500',
        error: 'text-red-500',
        info: 'text-blue-500',
        warning: 'text-amber-500',
    };

    const icons = {
        success: <CheckCircle size={20} className={iconColors.success} />,
        error: <AlertCircle size={20} className={iconColors.error} />,
        info: <Info size={20} className={iconColors.info} />,
        warning: <AlertCircle size={20} className={iconColors.warning} />,
    };

    return (
        <div
            role={toast.type === 'error' ? 'alert' : 'status'}
            data-visible={isVisible}
            className="toast-viewport"
        >
            <div className={clsx(
                "toast-panel flex items-center gap-3 px-4 py-3 rounded-xl shadow-lg border-2",
                bgColors[toast.type] || bgColors.info
            )}>
                <div className="shrink-0">
                    {icons[toast.type] || icons.info}
                </div>
                <div className="flex-1">
                    {toast.title && <h4 className="font-bold text-slate-800 text-sm">{toast.title}</h4>}
                    <p className="text-slate-600 text-sm font-medium">{toast.message}</p>
                </div>
                <button
                    onClick={() => {
                        setIsVisible(false);
                        setTimeout(onClose, 300); // Wait for animation
                    }}
                    className="icon-btn shrink-0"
                    aria-label="Đóng thông báo"
                >
                    <X size={20} />
                </button>
            </div>
        </div>
    );
}
