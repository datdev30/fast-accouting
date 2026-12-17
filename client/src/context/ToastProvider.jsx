import React, { useState, useCallback, useRef, useEffect } from 'react';
import Toast from '../components/Toast';
import { ToastContext } from './ToastContext';
import { describeInvalidFields, fieldLabel } from '../utils/formErrors';

export function ToastProvider({ children }) {
    const [toast, setToast] = useState(null);
    const timerIdRef = useRef(null);

    useEffect(() => {
        return () => {
            if (timerIdRef.current) {
                clearTimeout(timerIdRef.current);
            }
        };
    }, []);

    const showToast = useCallback((title, message, type = 'info', duration = 3000) => {
        if (timerIdRef.current) {
            clearTimeout(timerIdRef.current);
            timerIdRef.current = null;
        }

        setToast({ title, message, type });

        timerIdRef.current = setTimeout(() => {
            setToast(null);
            timerIdRef.current = null;
        }, duration);
    }, []);

    // Thay bong bóng báo lỗi của trình duyệt bằng toast cho mọi form
    useEffect(() => {
        let invalid = [];
        const onInvalid = (event) => {
            event.preventDefault();
            invalid.push(event.target);
            if (invalid.length > 1) return;
            setTimeout(() => {
                const fields = invalid.map((el) => ({ label: fieldLabel(el), validity: el.validity, validationMessage: el.validationMessage, min: el.min, max: el.max }));
                const { title, message } = describeInvalidFields(fields);
                invalid[0].focus();
                invalid = [];
                showToast(title, message, 'error', 5000);
            });
        };
        document.addEventListener('invalid', onInvalid, true);
        return () => document.removeEventListener('invalid', onInvalid, true);
    }, [showToast]);

    const hideToast = useCallback(() => {
        if (timerIdRef.current) {
            clearTimeout(timerIdRef.current);
            timerIdRef.current = null;
        }
        setToast(null);
    }, []);

    return (
        <ToastContext.Provider value={{ showToast, hideToast }}>
            {children}
            <Toast toast={toast} onClose={hideToast} />
        </ToastContext.Provider>
    );
}
