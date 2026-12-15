import { useEffect, useId, useRef, useState } from 'react';
import { Calendar } from 'lucide-react';
import { clsx } from 'clsx';
import { toDisplayDate, parseDate, isValidDate, maskDate } from '../utils/dateUtils';

const errorOf = (text) => {
    if (!text || isValidDate(text)) return '';
    return text.length < 10 ? 'Ngày chưa đầy đủ (dd/mm/yyyy)' : 'Ngày không hợp lệ (dd/mm/yyyy)';
};

/**
 * Ô nhập ngày dùng chung: gõ số tự thêm dấu /, hoặc bấm nút lịch để chọn.
 * value và onChange dùng yyyy-mm-dd; chỉ báo ra ngoài khi ngày đủ và hợp lệ, hoặc khi xóa trống.
 */
export default function DateInput({ value, onChange, className = 'input', placeholder = 'dd/mm/yyyy', ...props }) {
    const [text, setText] = useState(() => toDisplayDate(value));
    const [touched, setTouched] = useState(false);
    const inputRef = useRef(null);
    const pickerRef = useRef(null);
    const errorId = useId();
    const error = errorOf(text);
    const showError = touched && Boolean(error);

    // Giá trị đổi từ bên ngoài thì hiển thị lại theo giá trị mới
    const [shownValue, setShownValue] = useState(value);
    if (value !== shownValue) {
        setShownValue(value);
        setText(toDisplayDate(value));
        setTouched(false);
    }

    // Chặn form gửi đi khi ngày đang gõ dở
    useEffect(() => {
        inputRef.current?.setCustomValidity(error);
    }, [error]);

    const emit = (ymd) => onChange({ target: { value: ymd } });

    const handleChange = (e) => {
        const { value: typed, selectionStart } = e.target;
        const next = maskDate(typed, text);
        const growing = next.length > text.length;

        // Giữ con trỏ sau đúng chữ số vừa sửa
        const digitsBefore = typed.slice(0, selectionStart).replace(/\D/g, '').length;
        let caret = 0;
        for (let seen = 0; caret < next.length && seen < digitsBefore; caret++) {
            if (next[caret] !== '/') seen++;
        }
        if (growing && (next[caret] === '/' || caret === next.length - 1)) caret++;
        e.target.value = next;
        e.target.setSelectionRange(caret, caret);

        setText(next);
        setTouched(false);
        if (next === '') emit('');
        else if (isValidDate(next) && parseDate(next) !== value) emit(parseDate(next));
    };

    const openPicker = () => {
        try {
            pickerRef.current.showPicker();
        } catch {
            pickerRef.current.focus();
            pickerRef.current.click();
        }
    };

    return (
        <div className="w-full">
            <div className="relative">
                <input
                    {...props}
                    ref={inputRef}
                    type="text"
                    inputMode="numeric"
                    autoComplete="off"
                    placeholder={placeholder}
                    className={clsx(className, '!pr-[var(--tap-min)] tabular-nums', showError && 'border-red-500 focus:border-red-500 focus:ring-red-500/20')}
                    value={text}
                    onChange={handleChange}
                    onBlur={() => setTouched(true)}
                    aria-invalid={showError}
                    aria-describedby={showError ? errorId : undefined}
                />
                <div className="absolute inset-y-0 right-0 w-[var(--tap-min)] overflow-hidden">
                    <input
                        ref={pickerRef}
                        type="date"
                        tabIndex={-1}
                        aria-hidden
                        disabled={props.disabled}
                        value={value || ''}
                        onChange={(e) => emit(e.target.value)}
                        className="pointer-events-none absolute inset-0 h-full w-full opacity-0"
                    />
                    <button
                        type="button"
                        onClick={openPicker}
                        disabled={props.disabled}
                        aria-label="Mở lịch"
                        className="absolute inset-0 flex items-center justify-center rounded-lg text-slate-400 hover:text-blue-700"
                    >
                        <Calendar size={18} aria-hidden />
                    </button>
                </div>
            </div>
            {showError && <p id={errorId} className="mt-1 text-left text-xs font-medium text-red-600">{error}</p>}
        </div>
    );
}
