import React, { createContext, useContext, useState, useCallback, useRef, useEffect } from 'react';
import Toast from '../components/Toast';
import { describeInvalidFields, fieldLabel } from '../utils/formErrors';

const ToastContext = createContext(null);

export const useToast = () => {
    const context = useContext(ToastContext);
    if (!context) {
        throw new Error('useToast must be used within a ToastProvider');
    }
    return context;
};

export const ToastProvider = ({ children }) => {
    const [toast, setToast] = useState(null);
    const timerIdRef = useRef(null);

    // Cleanup timer on unmount
    useEffect(() => {
        return () => {
            if (timerIdRef.current) {
                clearTimeout(timerIdRef.current);
            }
        };
    }, []);

    const showToast = useCallback((title, message, type = 'info', duration = 3000) => {
        // Clear existing timer
        if (timerIdRef.current) {
            clearTimeout(timerIdRef.current);
            timerIdRef.current = null;
        }

        setToast({ title, message, type });

        // Set new timer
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
            // Trình duyệt báo từng ô một, đợi đủ rồi mới hiện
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
};
