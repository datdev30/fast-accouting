import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Info, BookOpen, Calculator, Users, DatabaseBackup, LogOut, ChevronRight, ChevronDown, CreditCard, Bell, Cloud, Eye, EyeOff, Copy, ExternalLink, Loader2, AlertCircle, CalendarRange, History } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useWorkingYear } from '../context/WorkingYearContext';
import SelectMenu from '../components/SelectMenu';
import { useToast } from '../context/ToastContext';
import { getApiErrorMessage } from '../utils/errorMessage';
import { getDriveOAuthRefreshToken, updateDriveOAuthRefreshToken, getDriveOAuthGenerateUrl, handleDriveOAuthCallback } from '../services/api';
import Button from '../components/Button';

const TONES = {
    slate: 'bg-slate-100 text-slate-600',
    blue: 'bg-blue-50 text-blue-600',
    emerald: 'bg-emerald-50 text-emerald-600',
    amber: 'bg-amber-50 text-amber-600',
    violet: 'bg-violet-50 text-violet-600',
    red: 'bg-red-50 text-red-500',
};

/** Phần chữ của một hàng cài đặt: ô icon, tên và mô tả ngắn. */
const RowBody = ({ icon, tone = 'slate', label, desc, descClassName = 'text-slate-500' }) => {
    const Icon = icon;
    return (
    <>
        <span className={`settings-row__icon ${TONES[tone]}`}><Icon size={18} /></span>
        <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold text-slate-800">{label}</span>
            {desc && <span className={`block truncate text-xs ${descClassName}`}>{desc}</span>}
        </span>
    </>
    );
};

/** mobileOnly: mục đã có ở thanh bên desktop, chỉ hiện khi dùng thanh tab dưới (điện thoại + tablet). */
const SettingLink = ({ to, mobileOnly, ...row }) => (
    <Link to={to} className={`settings-row group ${mobileOnly ? 'desk:hidden' : ''}`}>
        <RowBody {...row} />
        <ChevronRight size={18} className="shrink-0 text-slate-300 group-hover:text-blue-600" />
    </Link>
);

const Group = ({ title, children, className = '' }) => (
    <section className={className}>
        <h3 className="settings-group__title">{title}</h3>
        <div className="settings-group">{children}</div>
    </section>
);

export default function Settings() {
    const { user, logout } = useAuth();
    const { year: workingYear, availableYears, setYear, isChanging, isAdmin: yearAdmin } = useWorkingYear();
    const navigate = useNavigate();
    const { showToast } = useToast();
    const queryClient = useQueryClient();
    const isAdmin = user?.role === 'ADMIN';

    const [showToken, setShowToken] = useState(false);
    const [manualToken, setManualToken] = useState('');
    const [oauthUrl, setOAuthUrl] = useState(null);
    const [oauthCode, setOAuthCode] = useState('');

    const { data: tokenData, isLoading: isLoadingToken } = useQuery({
        queryKey: ['drive-oauth-refresh-token'],
        queryFn: getDriveOAuthRefreshToken,
        enabled: isAdmin,
        retry: 1
    });

    const updateMutation = useMutation({
        mutationFn: updateDriveOAuthRefreshToken,
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ['drive-oauth-refresh-token'] });
            setManualToken('');
            showToast('Thành công', 'Đã lưu refresh token thành công', 'success');
        },
        onError: (err) => {
            showToast('Lỗi', getApiErrorMessage(err, 'Lưu Google Drive refresh token'), 'error');
        }
    });

    const generateUrlMutation = useMutation({
        mutationFn: getDriveOAuthGenerateUrl,
        onSuccess: (data) => {
            setOAuthUrl(data.auth_url);
            showToast('Thành công', 'Đã tạo OAuth URL. Mở link và copy code sau khi authorize.', 'success');
        },
        onError: (err) => {
            showToast('Lỗi', getApiErrorMessage(err, 'Tạo URL OAuth Google Drive'), 'error');
        }
    });

    const callbackMutation = useMutation({
        mutationFn: handleDriveOAuthCallback,
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ['drive-oauth-refresh-token'] });
            setOAuthCode('');
            setOAuthUrl(null);
            showToast('Thành công', 'Đã tạo và lưu refresh token thành công', 'success');
        },
        onError: (err) => {
            showToast('Lỗi', getApiErrorMessage(err, 'Đổi authorization code lấy refresh token'), 'error');
        }
    });

    const handleCopyToken = (token) => {
        navigator.clipboard.writeText(token);
        showToast('Thành công', 'Đã copy refresh token', 'success');
    };

    const handleSaveManualToken = () => {
        if (!manualToken.trim()) {
            showToast('Lỗi', 'Vui lòng nhập refresh token', 'error');
            return;
        }
        updateMutation.mutate(manualToken.trim());
    };

    const handleGenerateToken = () => {
        generateUrlMutation.mutate();
    };

    const handleProcessCallback = () => {
        if (!oauthCode.trim()) {
            showToast('Lỗi', 'Vui lòng nhập authorization code', 'error');
            return;
        }
        callbackMutation.mutate(oauthCode.trim());
    };

    const handleLogout = () => {
        logout();
        navigate('/login');
    };

    const driveStatus = isLoadingToken
        ? { desc: 'Đang kiểm tra…' }
        : tokenData?.has_token
            ? { desc: 'Đã có refresh token', descClassName: 'text-emerald-600' }
            : { desc: 'Chưa có refresh token', descClassName: 'text-amber-600' };

    return (
        <div className="mx-auto max-w-2xl space-y-5 animate-fade-in">
            <h1 className="section-title">Cài đặt</h1>

            <Group title="Chung" className="desk:hidden">
                <div className="settings-row">
                    <RowBody icon={CalendarRange} tone="blue" label="Năm làm việc" desc="Chỉ lọc giao dịch theo năm" />
                    {yearAdmin ? (
                        <SelectMenu
                            className="w-28 shrink-0 sm:w-36"
                            id="settings-working-year"
                            value={workingYear}
                            onChange={(y) => setYear(Number(y))}
                            disabled={isChanging}
                            ariaLabel="Chọn năm làm việc"
                            sheetTitle="Năm làm việc"
                            buttonClassName="font-mono text-base font-bold tracking-wide text-slate-900"
                            trailing={isChanging ? <Loader2 size={15} className="animate-spin text-blue-500" /> : null}
                            options={[
                                ...availableYears.map((y) => ({ value: y, label: String(y) })),
                                ...(availableYears.includes(workingYear + 1)
                                    ? []
                                    : [{ value: workingYear + 1, label: String(workingYear + 1), hint: 'mở năm mới' }]),
                            ]}
                        />
                    ) : (
                        <span className="shrink-0 font-mono text-base font-bold tracking-wide text-slate-700">{workingYear}</span>
                    )}
                </div>
                <SettingLink mobileOnly to="/info" icon={Info} label="Thông tin" desc="Phiên bản, cập nhật hệ thống" />
                <SettingLink mobileOnly to="/guide" icon={BookOpen} tone="violet" label="Hướng dẫn" desc="Cách dùng từng màn hình" />
            </Group>

            <Group title="Cấu hình">
                <SettingLink mobileOnly to="/interest-configs" icon={Calculator} tone="emerald" label="Lãi suất" desc="Các gói lãi vay" />
                <SettingLink to="/bank-account-config" icon={CreditCard} tone="blue" label="Tài khoản ngân hàng" desc="STK in trên phiếu" />
                <SettingLink to="/system-notification-config" icon={Bell} tone="amber" label="Thông báo hệ thống" desc="Bảng tin nội bộ và cảnh báo" />
            </Group>

            {isAdmin && (
                <Group title="Quản trị">
                    <SettingLink mobileOnly to="/users" icon={Users} label="Người dùng" desc="Tài khoản và vai trò" />
                    <SettingLink mobileOnly to="/backup-data" icon={DatabaseBackup} label="Sao lưu dữ liệu" desc="Tải về máy và khôi phục" />
                    <SettingLink mobileOnly to="/audit-log" icon={History} tone="violet" label="Nhật ký thao tác" desc="Ai đã làm gì, lúc nào" />
                    <details className="group/drive">
                        <summary className="settings-row cursor-pointer list-none [&::-webkit-details-marker]:hidden">
                            <RowBody icon={Cloud} tone="blue" label="Google Drive" {...driveStatus} />
                            <ChevronDown size={18} className="shrink-0 text-slate-300 transition-transform group-open/drive:rotate-180" />
                        </summary>
                        <div className="space-y-4 border-t border-slate-100 bg-slate-50/50 p-4">
                    {/* Current Token Display */}
                    {isLoadingToken ? (
                        <div className="flex items-center justify-center py-8">
                            <Loader2 size={24} className="animate-spin text-slate-400" />
                        </div>
                    ) : tokenData?.has_token ? (
                        <div className="space-y-3 p-4 bg-white rounded-xl border border-slate-200">
                            <div className="flex items-center justify-between">
                                <label htmlFor="settings-current-token" className="text-xs font-bold text-slate-600">
                                    Refresh Token hiện tại
                                </label>
                                <button
                                    type="button"
                                    onClick={() => setShowToken(!showToken)}
                                    aria-label={showToken ? 'Ẩn token' : 'Hiện token'}
                                    className="icon-btn"
                                >
                                    {showToken ? <EyeOff size={16} /> : <Eye size={16} />}
                                </button>
                            </div>
                            <div className="flex items-center gap-2">
                                <input
                                    id="settings-current-token"
                                    type="text"
                                    readOnly
                                    value={showToken ? tokenData.refresh_token_masked : '••••••••••••'}
                                    className="min-w-0 flex-1 bg-white border border-slate-200 rounded-lg px-3 py-2 text-sm font-mono text-slate-700"
                                />
                                <button
                                    onClick={() => handleCopyToken(tokenData.refresh_token_masked)}
                                    aria-label="Sao chép token"
                                    className="icon-btn"
                                    title="Copy"
                                >
                                    <Copy size={16} />
                                </button>
                            </div>
                            {tokenData.google_account_email && (
                                <p className="text-xs text-slate-500 break-all">
                                    Account: {tokenData.google_account_email}
                                </p>
                            )}
                            {tokenData.token_created_at && (
                                <p className="text-xs text-slate-500">
                                    Tạo lúc: {new Date(tokenData.token_created_at).toLocaleString('vi-VN')}
                                </p>
                            )}
                        </div>
                    ) : (
                        <div className="p-4 bg-amber-50 rounded-xl border border-amber-200">
                            <div className="flex items-start gap-2">
                                <AlertCircle size={16} className="text-amber-600 mt-0.5 shrink-0" />
                                <p className="text-sm text-amber-800">
                                    Chưa có refresh token. Vui lòng tạo mới hoặc nhập thủ công.
                                </p>
                            </div>
                        </div>
                    )}

                    {/* Manual Token Input */}
                    <div className="space-y-3">
                        <label htmlFor="settings-manual-token" className="block text-xs font-bold text-slate-600">
                            Nhập refresh token thủ công
                        </label>
                        <div className="flex gap-2">
                            <input
                                id="settings-manual-token"
                                type="text"
                                value={manualToken}
                                onChange={(e) => setManualToken(e.target.value)}
                                placeholder="Dán refresh token vào đây..."
                                className="min-w-0 flex-1 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm font-mono text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                            />
                            <Button action="save" onClick={handleSaveManualToken} loading={updateMutation.isPending} disabled={!manualToken.trim()} />
                        </div>
                    </div>

                    {/* Generate Token via OAuth */}
                    <div className="space-y-3 pt-4 border-t border-slate-200">
                        <p className="block text-xs font-bold text-slate-600">
                            Tạo refresh token mới (OAuth)
                        </p>
                        
                        {!oauthUrl ? (
                            <Button icon={ExternalLink} onClick={handleGenerateToken} loading={generateUrlMutation.isPending} className="w-full">
                                {generateUrlMutation.isPending ? 'Đang tạo URL...' : 'Tạo OAuth URL'}
                            </Button>
                        ) : (
                            <div className="space-y-3">
                                <div className="p-4 bg-blue-50 rounded-xl border border-blue-200">
                                    <p className="text-sm font-semibold text-blue-900 mb-2">Bước 1: Mở link này và authorize</p>
                                    <a
                                        href={oauthUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="text-sm text-blue-600 hover:text-blue-700 underline break-all flex items-center gap-2"
                                    >
                                        {oauthUrl}
                                        <ExternalLink size={14} />
                                    </a>
                                </div>
                                
                                <div className="space-y-2">
                                    <label htmlFor="settings-oauth-code" className="block text-xs font-semibold text-slate-600">
                                        Bước 2: Copy authorization code từ URL redirect và dán vào đây
                                    </label>
                                    <div className="flex gap-2">
                                        <input
                                            id="settings-oauth-code"
                                            type="text"
                                            value={oauthCode}
                                            onChange={(e) => setOAuthCode(e.target.value)}
                                            placeholder="Dán authorization code..."
                                            className="min-w-0 flex-1 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm font-mono text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                                        />
                                        <Button action="save" onClick={handleProcessCallback} loading={callbackMutation.isPending} disabled={!oauthCode.trim()}>Xử lý</Button>
                                    </div>
                                </div>

                                <Button
                                    action="cancel"
                                    onClick={() => {
                                        setOAuthUrl(null);
                                        setOAuthCode('');
                                    }}
                                    className="w-full"
                                />
                            </div>
                        )}
                    </div>
                        </div>
                    </details>
                </Group>
            )}

            <div className="settings-group desk:hidden">
                <button type="button" onClick={handleLogout} className="settings-row">
                    <RowBody icon={LogOut} tone="red" label={<span className="text-red-600">Đăng xuất</span>} desc={user?.displayName || user?.username} />
                </button>
            </div>
        </div>
    );
}
