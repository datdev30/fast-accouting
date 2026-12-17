import { createElement, useState } from 'react';
import { clsx } from 'clsx';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createUser, deleteUserSecure, getUsers, updateUser } from '../services/api';
import { ChevronRight, ShieldCheck, Store } from 'lucide-react';
import { Navigate } from 'react-router-dom';
import { useToast } from '../context/ToastContext';
import { getApiErrorMessage } from '../utils/errorMessage';
import { useAuth } from '../context/AuthContext';
import DeleteConfirmationModal from '../components/DeleteConfirmationModal';
import Avatar from '../components/Avatar';
import { ErrorStates } from '../components/ErrorState';
import { SkeletonTable } from '../components/SkeletonLoader';
import AppModal from '../components/AppModal';
import Button from '../components/Button';

const ROLES = [
    {
        value: 'ADMIN',
        label: 'Quản trị viên',
        summary: 'Toàn quyền: xóa dữ liệu, sửa hoặc hủy lần trả, sao lưu, cấu hình và quản lý người dùng.',
        icon: ShieldCheck,
        band: 'border-b border-slate-100 text-ink',
        badge: 'bg-ink text-white',
        muted: 'text-slate-500',
    },
    {
        value: 'SALE',
        label: 'Nhân viên bán hàng',
        summary: 'Xem và ghi khách hàng, giao dịch, lần trả mới. Không xóa dữ liệu, không vào phần quản trị.',
        icon: Store,
        band: 'border-b border-slate-100 text-ink',
        badge: 'bg-slate-100 text-slate-600',
        muted: 'text-slate-600',
    },
];

const nameOf = (u) => u.display_name?.trim() || u.username;

/** Khung một vai trò: quyền được làm gì và những ai đang giữ. Bấm vào một người để sửa. */
function RolePanel({ role, users, currentUsername, onEdit }) {
    const Icon = role.icon;
    return (
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white" aria-label={role.label}>
            <div className={clsx('flex gap-3 p-4 lg:px-5', role.band)}>
                <span className={clsx('flex h-11 w-11 shrink-0 items-center justify-center rounded-xl', role.badge)}><Icon size={22} aria-hidden /></span>
                <div className="min-w-0">
                    <h3 className="font-heading font-bold">{role.label} <span className="tabular-nums">({users.length})</span></h3>
                    <p className={clsx('mt-0.5 text-[13px] leading-relaxed lg:min-h-[2lh]', role.muted)}>{role.summary}</p>
                </div>
            </div>
            {users.length === 0 ? (
                <p className="p-5 text-center text-sm text-slate-500">Chưa có ai giữ vai trò này</p>
            ) : (
                <ul className="divide-y divide-slate-100">
                    {users.map((u) => (
                        <li key={u._id}>
                            <button
                                type="button"
                                onClick={() => onEdit(u)}
                                aria-label={`Sửa ${nameOf(u)}`}
                                className="flex w-full items-center gap-3 px-4 py-3.5 text-left transition-colors hover:bg-slate-50 lg:px-5"
                            >
                                <Avatar name={nameOf(u)} className="h-11 w-11 rounded-xl font-heading text-sm" />
                                <span className="min-w-0 flex-1">
                                    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                                        <span className="break-words font-semibold text-slate-900">{nameOf(u)}</span>
                                        {u.username === currentUsername && <span className="rounded-md bg-emerald-50 px-1.5 py-0.5 text-xs font-semibold text-emerald-700">Đang đăng nhập</span>}
                                        {u.legacy_password && <span className="rounded-md bg-amber-50 px-1.5 py-0.5 text-xs font-semibold text-amber-800">Mật khẩu kiểu cũ, nên đặt lại</span>}
                                    </span>
                                    <span className="block break-all text-[13px] text-slate-500">@{u.username}</span>
                                </span>
                                <ChevronRight size={18} className="shrink-0 text-slate-400" aria-hidden />
                            </button>
                        </li>
                    ))}
                </ul>
            )}
        </section>
    );
}

export default function UserManagement() {
    const { user } = useAuth();
    const { showToast } = useToast();
    const queryClient = useQueryClient();

    const isAdmin = user?.role === 'ADMIN';

    const { data: users, isLoading, error, refetch } = useQuery({
        queryKey: ['users'],
        queryFn: getUsers,
        enabled: isAdmin
    });

    const [isOpen, setIsOpen] = useState(false);
    const [isEditing, setIsEditing] = useState(false);
    const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);


    const [formData, setFormData] = useState({
        _id: '',
        username: '',
        display_name: '',
        role: 'SALE',
        password: '',
        pin: ''
    });

    // Define handleClose before mutations that use it
    const handleClose = () => {
        setIsOpen(false);
        setIsEditing(false);
        setFormData({ _id: '', username: '', display_name: '', role: 'SALE', password: '', pin: '' });
    };

    const createMutation = useMutation({
        mutationFn: createUser,
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ['users'] });
            handleClose();
            showToast('Thành công', 'Đã tạo người dùng', 'success');
        },
        onError: (err) => {
            showToast('Lỗi', getApiErrorMessage(err, 'Tạo tài khoản người dùng'), 'error');
        }
    });

    const updateMutation = useMutation({
        mutationFn: ({ id, data }) => updateUser(id, data),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ['users'] });
            handleClose();
            showToast('Thành công', 'Đã cập nhật người dùng', 'success');
        },
        onError: (err) => {
            showToast('Lỗi', getApiErrorMessage(err, 'Cập nhật tài khoản người dùng'), 'error');
        }
    });

    const deleteMutation = useMutation({
        mutationFn: ({ id, pin }) => deleteUserSecure(id, pin),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ['users'] });
            setIsDeleteModalOpen(false);
            handleClose();
            showToast('Thành công', 'Đã xóa người dùng', 'success');
        },
        onError: (err) => {
            showToast('Lỗi', getApiErrorMessage(err, 'Xóa tài khoản người dùng'), 'error');
        }
    });

    const openCreate = () => {
        setIsEditing(false);
        setFormData({ _id: '', username: '', display_name: '', role: 'SALE', password: '', pin: '' });
        setIsOpen(true);
    };

    const openEdit = (u) => {
        setIsEditing(true);
        setFormData({
            _id: u._id,
            username: u.username || '',
            display_name: u.display_name || '',
            role: u.role || 'SALE',
            password: '', // optional reset
            pin: ''
        });
        setIsOpen(true);
    };

    const handleSubmit = (e) => {
        e.preventDefault();

        if (!isAdmin) {
            showToast('Không có quyền', 'Chỉ ADMIN mới được quản lý người dùng', 'error');
            return;
        }

        if (!isEditing) {
            // Validate username
            const username = formData.username?.trim() || '';
            if (!username) {
                showToast('Thiếu thông tin', 'Tên đăng nhập là bắt buộc', 'error');
                return;
            }
            if (username.length < 3 || username.length > 30) {
                showToast('Lỗi', 'Tên đăng nhập phải từ 3-30 ký tự', 'error');
                return;
            }
            if (!/^[a-zA-Z0-9_]+$/.test(username)) {
                showToast('Lỗi', 'Tên đăng nhập chỉ được chứa chữ, số và dấu gạch dưới', 'error');
                return;
            }

            // Validate password
            const password = formData.password || '';
            if (!password) {
                showToast('Thiếu thông tin', 'Mật khẩu là bắt buộc', 'error');
                return;
            }
            if (password.length < 6) {
                showToast('Lỗi', 'Mật khẩu phải có ít nhất 6 ký tự', 'error');
                return;
            }

            // Validate PIN if provided
            if (formData.pin) {
                const pin = formData.pin.trim();
                if (pin.length !== 4 || !/^\d{4}$/.test(pin)) {
                    showToast('Lỗi', 'PIN phải là 4 chữ số', 'error');
                    return;
                }
            }

            createMutation.mutate({
                username: username,
                password: password,
                display_name: formData.display_name?.trim() || '',
                role: formData.role,
                ...(formData.pin ? { pin: formData.pin.trim() } : {})
            });
            return;
        }

        // Validate password if provided
        if (formData.password) {
            if (formData.password.length < 6) {
                showToast('Lỗi', 'Mật khẩu phải có ít nhất 6 ký tự', 'error');
                return;
            }
        }

        // Validate PIN if provided
        if (formData.pin) {
            const pin = formData.pin.trim();
            if (pin.length !== 4 || !/^\d{4}$/.test(pin)) {
                showToast('Lỗi', 'PIN phải là 4 chữ số', 'error');
                return;
            }
        }

        updateMutation.mutate({
            id: formData._id,
            data: {
                display_name: formData.display_name?.trim() || '',
                role: formData.role,
                ...(formData.password ? { password: formData.password } : {}),
                ...(formData.pin ? { pin: formData.pin.trim() } : {})
            }
        });
    };

    const handleDeleteConfirm = (pin) => {
        if (!formData._id) return;
        deleteMutation.mutate({ id: formData._id, pin });
    };

    if (!isAdmin) {
        return <Navigate to="/overview" replace />;
    }

    const field = (name) => ({
        id: `user-${name}`,
        className: 'input',
        value: formData[name],
        onChange: (e) => setFormData((s) => ({ ...s, [name]: e.target.value })),
    });

    return (
        <div className="space-y-4 lg:space-y-5">
            <div className="flex items-center justify-between gap-3">
                <div>
                    <h2 className="section-title">Người dùng</h2>
                    <p className="section-subtitle mt-1">Bấm vào một người để sửa thông tin, đổi vai trò hoặc đặt lại mật khẩu</p>
                </div>
                <Button action="add" onClick={openCreate} aria-label="Thêm người dùng" className="btn-fab" />
            </div>

            {error ? (
                <ErrorStates.Network onRetry={refetch} error={error} showDetails={true} />
            ) : isLoading ? (
                <SkeletonTable rows={4} columns={2} />
            ) : (
                <div className="grid items-start gap-4 lg:grid-cols-2 lg:gap-5">
                    {ROLES.map((role) => (
                        <RolePanel
                            key={role.value}
                            role={role}
                            users={(users ?? []).filter((u) => (u.role || 'SALE') === role.value)}
                            currentUsername={user.username}
                            onEdit={openEdit}
                        />
                    ))}
                </div>
            )}

            <AppModal
                isOpen={isOpen}
                onClose={handleClose}
                size="2xl"
                title={isEditing ? 'Sửa người dùng' : 'Thêm người dùng'}
                icon={isEditing && <Avatar name={formData.display_name || formData.username} className="h-10 w-10 rounded-xl font-heading text-sm" />}
                footer={(
                    <div className="modal-actions">
                        {isEditing ? (
                            <Button action="delete" onClick={() => setIsDeleteModalOpen(true)} />
                        ) : null}
                            <Button action="cancel" onClick={handleClose} />
                            {/* Nút submit nằm NGOÀI <form> nhưng vẫn gửi được nhờ thuộc tính form=,
                                nhờ vậy chân modal dính đáy trong khi thân vẫn cuộn. */}
                            <Button type="submit" form="user-form" action="save" loading={createMutation.isPending || updateMutation.isPending}>
                                {isEditing ? 'Lưu thay đổi' : 'Tạo người dùng'}
                            </Button>
                    </div>
                )}
            >
                <form id="user-form" onSubmit={handleSubmit} className="space-y-5">
                    <div className="grid gap-4 sm:grid-cols-2">
                        <div>
                            <label className="field-label" htmlFor="user-username">Tên đăng nhập</label>
                            <input {...field('username')} disabled={isEditing} autoComplete="off" autoCapitalize="none" placeholder="vd: thanhcong" />
                        </div>
                        <div>
                            <label className="field-label" htmlFor="user-display_name">Tên hiển thị</label>
                            <input {...field('display_name')} placeholder="vd: Thành Công" />
                        </div>
                    </div>

                    <fieldset>
                        <legend className="field-label">Vai trò</legend>
                        <div className="grid gap-3 sm:grid-cols-2">
                            {ROLES.map(({ value, label, summary, icon }) => (
                                <label
                                    key={value}
                                    className="cursor-pointer rounded-xl border border-slate-200 p-3.5 transition-colors hover:border-slate-300 has-[:checked]:border-ink has-[:checked]:bg-slate-50 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-blue-500/40"
                                >
                                    <input
                                        type="radio"
                                        name="role"
                                        value={value}
                                        checked={formData.role === value}
                                        onChange={() => setFormData((s) => ({ ...s, role: value }))}
                                        className="sr-only"
                                    />
                                    <span className={clsx('flex items-center gap-2 font-semibold', formData.role === value ? 'text-blue-700' : 'text-slate-900')}>
                                        {createElement(icon, { size: 18, className: 'shrink-0', 'aria-hidden': true })} {label}
                                    </span>
                                    <span className="mt-1 block text-[13px] leading-relaxed text-slate-600">{summary}</span>
                                </label>
                            ))}
                        </div>
                    </fieldset>

                    <div className="grid gap-4 sm:grid-cols-2">
                        <div>
                            <label className="field-label" htmlFor="user-password">{isEditing ? 'Mật khẩu mới' : 'Mật khẩu'}</label>
                            <input {...field('password')} type="password" autoComplete="new-password" placeholder={isEditing ? 'Để trống nếu không đổi' : 'Ít nhất 6 ký tự'} />
                        </div>
                        <div>
                            <label className="field-label" htmlFor="user-pin">{isEditing ? 'Mã PIN mới' : 'Mã PIN'}</label>
                            <input {...field('pin')} type="password" autoComplete="off" inputMode="numeric" maxLength={4} placeholder={isEditing ? 'Để trống nếu không đổi' : '4 chữ số, dùng khi xác nhận'} />
                        </div>
                    </div>
                </form>
            </AppModal>

            <DeleteConfirmationModal
                isOpen={isDeleteModalOpen}
                onClose={() => setIsDeleteModalOpen(false)}
                onConfirm={handleDeleteConfirm}
                title="Xóa người dùng"
                warningMessage={`Xóa tài khoản ${formData.display_name || formData.username}? Người này sẽ không đăng nhập được nữa.`}
                isDeleting={deleteMutation.isPending}
            />
        </div>
    );
}
