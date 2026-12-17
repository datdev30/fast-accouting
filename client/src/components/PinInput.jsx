import React from 'react';
import { clsx } from 'clsx';

export const PIN_LENGTH = 4;

/** Ô nhập mã PIN: một input thật phủ lên 4 ô vẽ, nên dán, xóa và bàn phím số đều hoạt động tự nhiên. */
export default function PinInput({
    id = 'confirm-pin',
    inputRef,
    value,
    onChange,
    invalid = false,
    describedBy,
    autoFocus = false,
}) {
    return (
        <div className="group relative mx-auto w-fit">
            <div className="flex gap-3" aria-hidden>
                {Array.from({ length: PIN_LENGTH }, (_, i) => {
                    const filled = i < value.length;
                    const active = i === Math.min(value.length, PIN_LENGTH - 1);
                    return (
                        <span
                            key={i}
                            className={clsx(
                                'flex h-14 w-13 items-center justify-center rounded-[0.75rem] border-[1.5px] transition-colors',
                                invalid
                                    ? 'border-red-300 bg-red-50/40'
                                    : filled
                                        ? 'border-ink bg-white'
                                        : 'border-slate-200 bg-slate-50',
                                active && (invalid
                                    ? 'group-focus-within:border-red-500 group-focus-within:bg-white group-focus-within:ring-4 group-focus-within:ring-red-500/15'
                                    : 'group-focus-within:border-blue-600 group-focus-within:bg-white group-focus-within:ring-4 group-focus-within:ring-blue-500/15')
                            )}
                        >
                            {filled && <span className="h-3 w-3 rounded-full bg-ink" />}
                        </span>
                    );
                })}
            </div>
            <input
                ref={inputRef}
                id={id}
                type="password"
                required
                inputMode="numeric"
                autoComplete="off"
                maxLength={PIN_LENGTH}
                data-autofocus={autoFocus ? '' : undefined}
                aria-invalid={invalid || undefined}
                aria-describedby={describedBy}
                className="absolute inset-0 h-full w-full cursor-pointer text-base opacity-0 !outline-none"
                value={value}
                onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, PIN_LENGTH))}
            />
        </div>
    );
}
