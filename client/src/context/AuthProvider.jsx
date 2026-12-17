import React, { useState, useEffect } from 'react';
import api from '../services/api';
import { AuthContext } from './AuthContext';
import { useToast } from './ToastContext';
import { getApiErrorMessage } from '../utils/errorMessage';
import { saveFile } from '../utils/saveFile';
import { clearReports } from '../utils/reportCache';
import { queryClient } from '../queryClient';

/** Xóa dữ liệu đã tải để người đăng nhập sau không thấy. */
const clearLoadedData = () => {
    clearReports();
    queryClient.clear();
};

export function AuthProvider({ children }) {
    const [user, setUser] = useState(null);
    const [loading, setLoading] = useState(true);
    const [isBackingUp, setIsBackingUp] = useState(false);
    const { showToast } = useToast();

    useEffect(() => {
        const checkAuth = async () => {
            const token = localStorage.getItem('token');
            if (token) {
                try {
                    api.defaults.headers.common['Authorization'] = `Bearer ${token}`;
                    const res = await api.get('/auth/me');
                    setUser({
                        username: res.data.username,
                        displayName: res.data.display_name || res.data.username,
                        role: res.data.role || null
                    });
                } catch (error) {
                    console.error('Auth check failed', error);
                    localStorage.removeItem('token');
                    clearLoadedData();
                    delete api.defaults.headers.common['Authorization'];
                }
            }
            setLoading(false);
        };
        checkAuth();
    }, []);

    const login = async (username, password) => {
        const res = await api.post('/auth/login', { username, password });
        const { token, username: userField, display_name, role } = res.data;

        localStorage.setItem('token', token);
        api.defaults.headers.common['Authorization'] = `Bearer ${token}`;
        setUser({
            username: userField,
            displayName: display_name || userField,
            role: role || null
        });
        return true;
    };

    const register = async (username, password) => {
        await api.post('/auth/register', { username, password });
        return true;
    };

    const performBackup = async () => {
        setIsBackingUp(true);
        try {
            await new Promise(r => setTimeout(r, 800));

            const res = await api.post(
                '/reports/batch-export',
                { output_path: null },
                { responseType: 'blob' }
            );

            const contentDisposition = res.headers?.['content-disposition'] || '';
            const match = /filename="?([^";]+)"?/i.exec(contentDisposition);
            const fileName = match?.[1] || 'reports.zip';

            const blob = res.data instanceof Blob ? res.data : new Blob([res.data], { type: 'application/zip' });
            await saveFile(blob, fileName);
            return true;
        } catch (e) {
            console.error('Backup failed', e);
            showToast('Lỗi sao lưu', getApiErrorMessage(e, 'Xuất báo cáo PDF (batch-export)'), 'error');
            return false;
        } finally {
            setIsBackingUp(false);
        }
    };

    const logout = async () => {
        try {
            await api.post('/auth/logout');
        } catch (e) {
            console.error('Logout error', e);
        }
        localStorage.removeItem('token');
        delete api.defaults.headers.common['Authorization'];
        setUser(null);
        clearLoadedData();
    };

    return (
        <AuthContext.Provider value={{ user, login, register, logout, loading, isBackingUp, triggerBatchExport: performBackup }}>
            {children}
        </AuthContext.Provider>
    );
}
