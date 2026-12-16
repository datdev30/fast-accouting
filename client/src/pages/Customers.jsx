import AppModal from '../components/AppModal';
import React, { useState, useRef, useCallback, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { getCustomers, createCustomer, updateCustomer, deleteCustomerSecure, getTransactions, getInterestConfigs, updateTransaction, deleteTransactionSecure, fetchTransactionImageBlob } from '../services/api';
import { Plus, Search, Edit2, User, MapPin, ChevronRight, Check, History, Image as ImageIcon, AlertCircle } from 'lucide-react';
import { useToast } from '../context/ToastContext';
import { getApiErrorMessage } from '../utils/errorMessage';
import { useAuth } from '../context/AuthContext';
import DeleteConfirmationModal from '../components/DeleteConfirmationModal';
import { clsx } from 'clsx';
import Avatar from '../components/Avatar';
import DebtHistoryEntry from '../components/DebtHistoryEntry';
import DateInput from '../components/DateInput';
import StatusDropdown from '../components/StatusDropdown';
import SelectMenu from '../components/SelectMenu';
import { SkeletonTable } from '../components/SkeletonLoader';
import { EmptyStates } from '../components/EmptyState';
import { ErrorStates } from '../components/ErrorState';
import Button from '../components/Button';
import { todayYmd } from '../utils/dateUtils';
import { smartSearch } from '../utils/smartSearch';

const debtOf = (c) => Number(c.total_debt) || 0;

/** Thẻ một khách: bấm vào thì mở trang công nợ. Trên điện thoại thu gọn thành một dòng. */
function CustomerCard({ customer, onHistory, onEdit }) {
    const debt = debtOf(customer);
    const owing = debt > 0;
    return (
        <li className="relative flex items-center gap-3 p-4 transition hover:bg-slate-50 lg:flex-col lg:items-stretch lg:gap-4 lg:rounded-2xl lg:border lg:border-slate-200 lg:bg-white lg:p-5 lg:hover:border-blue-300 lg:hover:bg-white lg:hover:shadow-md">
            <div className="flex min-w-0 flex-1 items-center gap-3">
                <Avatar name={customer.name} className="h-11 w-11 rounded-xl font-heading text-sm lg:h-12 lg:w-12" />
                <div className="min-w-0 flex-1">
                    <Link
                        to={`/customers/${customer.id}/debt`}
                        className="block break-words font-heading font-bold leading-snug text-slate-900 after:absolute after:inset-0 after:rounded-2xl"
                    >
                        {customer.name}
                    </Link>
                    <p className="truncate text-[13px] text-slate-500">
                        {[`${customer.transaction_count || 0} giao dịch`, customer.contact_info?.trim()].filter(Boolean).join(' · ')}
                    </p>
                </div>
            </div>
            <div className="flex shrink-0 items-end justify-between gap-3">
                <div className="text-right lg:text-left">
                    <p className="hidden text-[13px] text-slate-500 lg:block">{owing ? 'Còn phải thu' : 'Công nợ'}</p>
                    {owing ? (
                        <p className="whitespace-nowrap font-bold tabular-nums text-slate-900 lg:text-xl">{debt.toLocaleString('vi-VN')}<span className="hidden lg:inline"> ₫</span></p>
                    ) : (
                        <p className="flex items-center gap-1 whitespace-nowrap font-semibold text-emerald-700 lg:text-xl lg:font-bold"><Check size={18} aria-hidden /> Đã tất toán</p>
                    )}
                </div>
                <div className="relative z-[1] -mb-1 -mr-2 hidden lg:flex">
                    <Button look="neutral" icon={History} iconOnly onClick={() => onHistory(customer)} aria-label={`Lịch sử giao dịch của ${customer.name}`} />
                    <Button action="edit" iconOnly onClick={() => onEdit(customer)} aria-label={`Sửa thông tin ${customer.name}`} />
                </div>
            </div>
        </li>
    );
}

export default function Customers() {
    const queryClient = useQueryClient();
    const { showToast } = useToast();
    const { user } = useAuth();
    const isAdmin = user?.role === 'ADMIN';

    const formatMoneyComma = (value) => {
        const n = typeof value === 'string' ? Number(value.replace(/,/g, '')) : Number(value);
        if (!Number.isFinite(n)) return '';
        return n.toLocaleString('en-US');
    };
    const location = useLocation();
    const navigate = useNavigate();
    // Tổng quan mở thẳng form tạo mới (create); trang công nợ mở thẳng form sửa (edit)
    const editRequest = location.state?.edit;
    const returnAfterClose = useRef(Boolean(editRequest));
    const [isOpen, setIsOpen] = useState(() => Boolean(location.state?.create || editRequest));
    useEffect(() => {
        if (location.state?.create || location.state?.edit) navigate('.', { replace: true, state: null });
    }, [location.state, navigate]);
    const [isEdit, setIsEdit] = useState(() => Boolean(editRequest));
    const [isHistoryView, setIsHistoryView] = useState(false);
    const [currentId, setCurrentId] = useState(() => editRequest?.id ?? null);
    const [searchTerm, setSearchTerm] = useState('');
    const [debtFilter, setDebtFilter] = useState('ALL');

    const [formData, setFormData] = useState(() => ({ name: editRequest?.name ?? '', contact_info: editRequest?.contact_info ?? '' }));
    const [nameError, setNameError] = useState('');
    const [contactInfoError, setContactInfoError] = useState('');

    // Modal refs for focus trap
    const nameInputRef = useRef(null);
    const txContentRef = useRef(null);

    // Transaction Edit State
    const [isTxModalOpen, setIsTxModalOpen] = useState(false);
    const [editingTxId, setEditingTxId] = useState(null);
    const [isTxDeleteModalOpen, setIsTxDeleteModalOpen] = useState(false);
    const [txHasImage, setTxHasImage] = useState(false);
    const [isTxImageModalOpen, setIsTxImageModalOpen] = useState(false);
    const [txImageUrl, setTxImageUrl] = useState(null);
    const [txImageLoading, setTxImageLoading] = useState(false);
    const [txImageError, setTxImageError] = useState('');
    const [txFormData, setTxFormData] = useState({
        customer_id: '',
        type: '',
        amount: '',
        content: '',
        transaction_date: todayYmd(),
        status: 'OPEN',
        closed_at: todayYmd()
    });

    const { data: customers, isLoading: isLoadingCustomers, error: customersError, refetch: refetchCustomers } = useQuery({
        queryKey: ['customers'],
        queryFn: getCustomers,
        retry: 1
    });

    // Fetch transactions chỉ khi mở xem lịch sử (nút History)
    const { data: customerTransactions, isLoading: isLoadingTransactions } = useQuery({
        queryKey: ['transactions', currentId],
        queryFn: () => getTransactions(currentId),
        enabled: !!currentId && isHistoryView && isOpen
    });

    const { data: configs } = useQuery({ queryKey: ['interest-configs'], queryFn: getInterestConfigs });

    const createMutation = useMutation({
        mutationFn: createCustomer,
        onSuccess: () => {
            queryClient.invalidateQueries(['customers']);
            handleClose();
            showToast('Thành công', `Đã thêm khách hàng "${formData.name}"`, 'success');
        },
        onError: (err) => {
            showToast('Lỗi', getApiErrorMessage(err, 'Tạo khách hàng'), 'error');
        }
    });

    const updateMutation = useMutation({
        mutationFn: ({ id, data }) => updateCustomer(id, data),
        onSuccess: () => {
            queryClient.invalidateQueries(['customers']);
            handleClose();
            showToast('Thành công', `Đã cập nhật thông tin "${formData.name}"`, 'success');
        },
        onError: (err) => {
            showToast('Lỗi', getApiErrorMessage(err, 'Cập nhật khách hàng'), 'error');
        }
    });

    const deleteMutation = useMutation({
        mutationFn: ({ id, pin }) => deleteCustomerSecure(id, pin),
        onSuccess: () => {
            queryClient.invalidateQueries(['customers']);
            setIsDeleteModalOpen(false);
            returnAfterClose.current = false;
            handleClose();
            showToast('Thành công', 'Đã xóa khách hàng và dữ liệu liên quan', 'success');
        },
        onError: (err) => {
            showToast('Lỗi', getApiErrorMessage(err, 'Xóa khách hàng'), 'error');
        }
    });

    const updateTxMutation = useMutation({
        mutationFn: ({ id, data }) => {
            const payload = { ...data };
            if (data.amount !== undefined) payload.amount = parseFloat(data.amount);
            return updateTransaction(id, payload);
        },
        onSuccess: () => {
            queryClient.invalidateQueries(['transactions', currentId]);
            queryClient.invalidateQueries(['customers']);
            handleTxClose();
            showToast('Thành công', 'Đã cập nhật giao dịch', 'success');
        },
        onError: (err) => {
            showToast('Lỗi', getApiErrorMessage(err, 'Cập nhật giao dịch (trang khách hàng)'), 'error');
        }
    });

    const deleteTxMutation = useMutation({
        mutationFn: ({ id, pin }) => deleteTransactionSecure(id, pin),
        onSuccess: () => {
            queryClient.invalidateQueries(['transactions', currentId]);
            queryClient.invalidateQueries(['customers']);
            setIsTxDeleteModalOpen(false);
            handleTxClose();
            showToast('Thành công', 'Đã xóa giao dịch', 'success');
        },
        onError: (err) => {
            showToast('Lỗi', getApiErrorMessage(err, 'Xóa giao dịch (trang khách hàng)'), 'error');
        }
    });

    const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
    const handleDeleteConfirm = (pin) => {
        if (currentId) {
            deleteMutation.mutate({ id: currentId, pin });
        }
    };


    const handleSubmit = (e) => {
        e.preventDefault();
        if (!validateCustomerForm()) {
            nameInputRef.current?.focus();
            return;
        }
        // Trim và normalize data trước khi submit
        const normalizedData = {
            name: formData.name.trim(),
            contact_info: formData.contact_info?.trim() || ''
        };
        if (isEdit) {
            updateMutation.mutate({ id: currentId, data: normalizedData });
        } else {
            createMutation.mutate(normalizedData);
        }
    };

    const handleEdit = (c) => {
        setIsHistoryView(false);
        setIsEdit(true);
        setCurrentId(c.id || c._id);
        setFormData({ name: c.name ?? '', contact_info: c.contact_info ?? '' });
        setIsOpen(true);
    };

    const handleOpenHistory = (c) => {
        setIsEdit(false);
        setIsHistoryView(true);
        setCurrentId(c.id || c._id);
        setFormData({ name: c.name ?? '', contact_info: c.contact_info ?? '' });
        setIsOpen(true);
    };

    const validateCustomerForm = () => {
        let isValid = true;
        setNameError('');
        setContactInfoError('');

        const name = formData.name.trim();
        if (!name) {
            setNameError('Vui lòng nhập tên khách hàng');
            isValid = false;
        } else if (name.length < 2) {
            setNameError('Tên khách hàng phải có ít nhất 2 ký tự');
            isValid = false;
        } else if (name.length > 100) {
            setNameError('Tên khách hàng không được vượt quá 100 ký tự');
            isValid = false;
        }

        if (formData.contact_info && formData.contact_info.length > 200) {
            setContactInfoError('Thông tin liên hệ không được vượt quá 200 ký tự');
            isValid = false;
        }

        return isValid;
    };

    const handleClose = useCallback(() => {
        setIsOpen(false);
        setIsEdit(false);
        setIsHistoryView(false);
        setCurrentId(null);
        setFormData({ name: '', contact_info: '' });
        setNameError('');
        setContactInfoError('');
        if (returnAfterClose.current) {
            returnAfterClose.current = false;
            navigate(-1);
        }
    }, [navigate]);



    // Define revokeTxImageUrl before handleTxClose
    const revokeTxImageUrl = useCallback(() => {
        if (txImageUrl) {
            try {
                URL.revokeObjectURL(txImageUrl);
            } catch {
                // ignore
            }
        }
        setTxImageUrl(null);
    }, [txImageUrl]);

    // Define handleTxClose before useEffect that uses it
    const handleTxClose = useCallback(() => {
        setIsTxModalOpen(false);
        setEditingTxId(null);
        setTxHasImage(false);
        setIsTxImageModalOpen(false);
        setTxImageLoading(false);
        setTxImageError('');
        revokeTxImageUrl();
    }, [revokeTxImageUrl]);


    const handleOpenTxImage = async () => {
        if (!editingTxId) return;

        // Use backend metadata to indicate presence; avoid slow "try to load" behavior.
        if (!txHasImage) {
            showToast('Thông báo', 'Giao dịch chưa có ảnh', 'info');
            return;
        }

        setIsTxImageModalOpen(true);
        setTxImageError('');

        // If already loaded for current tx, just show it.
        if (txImageUrl) return;

        setTxImageLoading(true);
        try {
            const blob = await fetchTransactionImageBlob(editingTxId);
            const url = URL.createObjectURL(blob);
            setTxImageUrl(url);
        } catch (err) {
            const message = getApiErrorMessage(err, 'Tải ảnh chứng từ giao dịch');
            setTxImageError(message);
            showToast('Lỗi', message, 'error');
        } finally {
            setTxImageLoading(false);
        }
    };

    const handleCloseTxImage = () => {
        setIsTxImageModalOpen(false);
        setTxImageLoading(false);
        setTxImageError('');
        revokeTxImageUrl();
    };




    const handleTxEdit = (tx) => {
        setEditingTxId(tx._id);
        setTxHasImage(tx.image_drive_file_id !== undefined ? Boolean(tx.image_drive_file_id) : false);
        setTxFormData({
            customer_id: tx.customer_id,
            type: tx.type,
            amount: tx.amount,
            content: tx.content,
            transaction_date: tx.transaction_date.split('T')[0],
            status: tx.status,
            closed_at: tx.closed_at ? tx.closed_at.split('T')[0] : todayYmd()
        });
        setIsTxImageModalOpen(false);
        setTxImageLoading(false);
        setTxImageError('');
        revokeTxImageUrl();
        setIsTxModalOpen(true);
    };

    const handleTxSubmit = (e) => {
        e.preventDefault();

        if (txFormData.status === 'PAID') {
            const txDate = new Date(txFormData.transaction_date);
            const paidDate = new Date(txFormData.closed_at);
            if (!isNaN(txDate.getTime()) && !isNaN(paidDate.getTime()) && paidDate < txDate) {
                showToast('Lỗi', 'Ngày thanh toán không được nhỏ hơn ngày giao dịch', 'error');
                return;
            }
        }

        updateTxMutation.mutate({ id: editingTxId, data: txFormData });
    };

    const handleTxDeleteConfirm = (pin) => {
        if (editingTxId) {
            deleteTxMutation.mutate({ id: editingTxId, pin });
        }
    };

    const searching = searchTerm.trim() !== '';
    const filteredCustomers = smartSearch(customers, searchTerm, (c) => [c.name, c.contact_info]);
    // Đang tìm thì giữ thứ tự khớp nhất, không thì xếp theo số nợ
    const debtors = filteredCustomers.filter(c => debtOf(c) > 0);
    if (!searching) debtors.sort((a, b) => debtOf(b) - debtOf(a));
    const cleared = filteredCustomers.filter(c => debtOf(c) <= 0);
    const shownCustomers = { ALL: searching ? filteredCustomers : [...debtors, ...cleared], OPEN: debtors, CLEARED: cleared }[debtFilter];
    const allDebtors = customers?.filter(c => debtOf(c) > 0) ?? [];
    const totalDebt = allDebtors.reduce((sum, c) => sum + debtOf(c), 0);

    return (
        <div className="space-y-4 lg:space-y-5">
            <div className="flex items-center gap-3">
                <h1 className="flex-1 font-heading text-xl font-bold text-slate-900 md:text-2xl">Khách hàng</h1>
                <Button action="add" onClick={() => setIsOpen(true)} aria-label="Thêm khách hàng" className="btn-fab" />
            </div>
            <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white" aria-label="Tổng quan khách hàng">
                <div className="flex flex-col gap-4 p-4 text-ink lg:flex-row lg:items-center lg:px-5">
                    <div className="min-w-0 lg:flex-1">
                        <p className="text-[13px] text-slate-500">Tổng phải thu</p>
                        <p className="whitespace-nowrap text-3xl font-bold leading-tight tabular-nums">{customers ? `${totalDebt.toLocaleString('vi-VN')} ₫` : '—'}</p>
                    </div>
                    <dl className="grid grid-cols-2 gap-4 border-t border-slate-200 pt-3 tabular-nums lg:flex lg:gap-10 lg:border-0 lg:pt-0">
                        {[['Còn nợ', allDebtors.length], ['Đã tất toán', (customers?.length ?? 0) - allDebtors.length]].map(([label, count]) => (
                            <div key={label}>
                                <dt className="text-[13px] text-slate-500">{label}</dt>
                                <dd className="whitespace-nowrap text-base font-semibold">{customers ? `${count} khách` : '—'}</dd>
                            </div>
                        ))}
                    </dl>
                </div>
            </section>

            <div className="flex items-center gap-2">
                <div className="group relative min-w-0 flex-1">
                    <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3 text-slate-400 transition-colors group-focus-within:text-blue-500">
                        <Search size={18} className="shrink-0" />
                    </div>
                    <input
                        type="text"
                        aria-label="Tìm khách hàng"
                        placeholder="Tìm theo tên, số điện thoại, địa chỉ"
                        className="input-filter input-icon w-full min-w-0 text-ellipsis pr-3"
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                    />
                </div>
                <SelectMenu
                    className="shrink-0"
                    chip="Trạng thái"
                    value={debtFilter}
                    onChange={setDebtFilter}
                    options={[
                        { value: 'ALL', label: 'Tất cả', hint: filteredCustomers.length },
                        { value: 'OPEN', label: 'Còn nợ', hint: debtors.length },
                        { value: 'CLEARED', label: 'Đã tất toán', hint: cleared.length },
                    ]}
                />
            </div>
            {/* Modal khách hàng — hai chế độ loại trừ nhau: form hoặc xem lịch sử */}
            <AppModal
                isOpen={isOpen}
                onClose={handleClose}
                size={isHistoryView ? 'full' : 'lg'}
                title={isHistoryView ? 'Lịch sử giao dịch' : isEdit ? 'Cập Nhật Thông Tin' : 'Thêm Khách Hàng Mới'}
                icon={(
                    <div className={clsx(
                        'flex shrink-0 items-center justify-center rounded-xl p-2.5',
                        isHistoryView || isEdit ? 'bg-blue-50 text-blue-600' : 'bg-emerald-50 text-emerald-700'
                    )}>
                        {isHistoryView ? <History size={22} /> : isEdit ? <Edit2 size={22} /> : <Plus size={22} />}
                    </div>
                )}
                bodyClassName={isHistoryView ? 'bg-slate-50/30 p-0' : undefined}
                footer={!isHistoryView && (
                    <div className="modal-actions">
                        {isEdit && isAdmin && (
                            <Button action="delete" onClick={() => setIsDeleteModalOpen(true)} />
                        )}
                        <Button action="cancel" onClick={handleClose} />
                        <Button type="submit" form="customer-form" action="save" loading={createMutation.isPending || updateMutation.isPending}>
                            {createMutation.isPending || updateMutation.isPending
                                ? 'Đang xử lý…'
                                : (isEdit ? 'Lưu thay đổi' : 'Tạo khách hàng')}
                        </Button>
                    </div>
                )}
            >
                {!isHistoryView && (
                    <>
                        <p className="mb-3 text-sm font-medium  text-slate-400">
                            {isEdit ? 'Chỉnh sửa hồ sơ khách hàng' : 'Khởi tạo đối tác mới'}
                        </p>
                        <form id="customer-form" onSubmit={handleSubmit} className="space-y-4">
                        <div className="space-y-2">
                            <label className="block text-xs font-semibold text-slate-600  ml-1">Họ và tên</label>
                            <div className="relative group">
                                <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-slate-400 group-focus-within:text-blue-500 transition-colors">
                                    <User size={18} />
                                </div>
                                <input
                                    ref={nameInputRef}
                                    required
                                    className={`w-full bg-slate-50 border rounded-xl pl-10 pr-3 py-2.5 outline-none focus:ring-2 focus:bg-white transition-all text-sm font-medium text-slate-800 placeholder:text-slate-300 shadow-inner ${
                                        nameError
                                            ? 'border-red-300 focus:ring-red-500/20 focus:border-red-500'
                                            : 'border-slate-100 focus:ring-blue-500/10 focus:border-blue-500'
                                    }`}
                                    value={formData.name}
                                    onChange={e => {
                                        setFormData({ ...formData, name: e.target.value });
                                        setNameError('');
                                    }}
                                    placeholder="Nhập tên khách hàng..."
                                    aria-invalid={!!nameError}
                                    aria-describedby={nameError ? 'name-error' : undefined}
                                />
                            </div>
                            {nameError && (
                                <p id="name-error" className="text-xs text-red-600 flex items-center gap-1.5 mt-1">
                                    <AlertCircle size={12} className="shrink-0" />
                                    {nameError}
                                </p>
                            )}
                        </div>

                        <div className="space-y-2">
                            <label className="block text-xs font-semibold text-slate-600  ml-1">Thông tin liên hệ</label>
                            <div className="relative group">
                                <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-slate-400 group-focus-within:text-blue-500 transition-colors">
                                    <MapPin size={18} />
                                </div>
                                <input
                                    className={`w-full bg-slate-50 border rounded-xl pl-10 pr-3 py-2.5 outline-none focus:ring-2 focus:bg-white transition-all text-sm font-medium text-slate-800 placeholder:text-slate-300 shadow-inner ${
                                        contactInfoError
                                            ? 'border-red-300 focus:ring-red-500/20 focus:border-red-500'
                                            : 'border-slate-100 focus:ring-blue-500/10 focus:border-blue-500'
                                    }`}
                                    value={formData.contact_info ?? ''}
                                    onChange={e => {
                                        setFormData({ ...formData, contact_info: e.target.value });
                                        setContactInfoError('');
                                    }}
                                    placeholder="SĐT, Địa chỉ, Ghi chú..."
                                    aria-invalid={!!contactInfoError}
                                    aria-describedby={contactInfoError ? 'contact-info-error' : undefined}
                                />
                            </div>
                            {contactInfoError && (
                                <p id="contact-info-error" className="text-xs text-red-600 flex items-center gap-1.5 mt-1">
                                    <AlertCircle size={12} className="shrink-0" />
                                    {contactInfoError}
                                </p>
                            )}
                        </div>
                        </form>
                    </>
                )}

                {isHistoryView && (
                    <div className="flex flex-col w-full bg-slate-50/30 overflow-hidden border-slate-100">
                        <div className="px-5 py-3 border-b border-slate-100 bg-white/50 flex items-center justify-between">
                            <div className="flex min-w-0 items-center gap-3 text-slate-800">
                                <Avatar name={customers?.find(x => (x.id || x._id) === currentId)?.name || ''} />
                                <span className="truncate font-bold text-base text-slate-900">
                                    {customers?.find(x => (x.id || x._id) === currentId)?.name || '—'}
                                </span>
                            </div>
                            <span className="shrink-0 rounded-full bg-blue-50 px-3 py-1 text-xs font-bold text-blue-700">
                                {customerTransactions?.length || 0} GD
                            </span>
                        </div>

                        <div className="flex-1 overflow-y-auto p-5 space-y-3 max-h-[min(700px,70vh)]">
                            {isLoadingTransactions ? (
                                <div className="h-48 flex items-center justify-center">
                                    <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-500"></div>
                                </div>
                            ) : customerTransactions?.length > 0 ? (
                                <ol className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-white">
                                    {[...customerTransactions]
                                        .sort((a, b) => new Date(b.transaction_date) - new Date(a.transaction_date))
                                        .map(tx => (
                                            <DebtHistoryEntry
                                                key={tx._id}
                                                transaction={tx}
                                                typeName={configs?.find(c => c.code === tx.type)?.name || tx.type}
                                                onClick={() => handleTxEdit(tx)}
                                            />
                                        ))}
                                </ol>
                            ) : (
                                <div className="h-48 flex flex-col items-center justify-center text-slate-400 opacity-60">
                                    <div className="w-16 h-16 bg-slate-100 rounded-full flex items-center justify-center mb-3">
                                        <History size={32} />
                                    </div>
                                    <p className="text-sm font-medium italic">Chưa có lịch sử giao dịch</p>
                                </div>
                            )}
                        </div>

                        <div className="p-4 border-t border-slate-100 bg-white/50 text-center">
                            <Link
                                to={`/customers/${currentId}/debt`}
                                className="text-[13px] font-bold text-blue-500  hover:text-blue-700 transition-colors flex items-center justify-center gap-2 group"
                            >
                                Xem chi tiết bảng nợ <ChevronRight size={14} className="group-hover:translate-x-1 transition-transform" />
                            </Link>
                        </div>
                    </div>
                )}
            </AppModal>

            {/* Transaction Edit Modal */}
            <AppModal
                isOpen={isTxModalOpen}
                onClose={handleTxClose}
                size="2xl"
                z={60}
                title="Chỉnh sửa giao dịch"
                icon={<div className="shrink-0 rounded-xl bg-blue-50 p-2.5 text-blue-600"><Edit2 size={22} /></div>}
                headerExtra={(
                    <button
                        type="button"
                        onClick={handleOpenTxImage}
                        title="Xem ảnh giao dịch"
                        aria-label="Xem ảnh giao dịch"
                        className={clsx('icon-btn', txHasImage && 'bg-blue-50 text-blue-600 hover:bg-blue-100')}
                        disabled={txImageLoading}
                    >
                        <ImageIcon size={22} />
                    </button>
                )}
                footer={(
                    <div className="modal-actions">
                        {isAdmin && (
                            <Button action="delete" onClick={() => setIsTxDeleteModalOpen(true)} />
                        )}
                        <Button action="cancel" onClick={handleTxClose} />
                        <Button type="submit" form="customer-tx-form" action="save" loading={updateTxMutation.isPending}>
                            {updateTxMutation.isPending ? 'Đang xử lý…' : 'Lưu thay đổi'}
                        </Button>
                    </div>
                )}
            >
                <p className="mb-3 text-sm font-medium  text-slate-400">Cập nhật thông tin chi tiết</p>
                <form id="customer-tx-form" onSubmit={handleTxSubmit} className="space-y-4">
                    {/* Type config selector */}
                    <div>
                        <label className="block text-xs font-semibold text-slate-600  mb-2 ml-1">Loại giao dịch</label>
                        <div className="flex flex-wrap gap-2">
                            {configs?.map((config) => {
                                const isSelected = txFormData.type === config.code;
                                return (
                                    <button
                                        key={config.code}
                                        type="button"
                                        onClick={() => setTxFormData({ ...txFormData, type: config.code })}
                                        aria-pressed={isSelected}
                                        className="chip"
                                    >
                                        {config.name}
                                    </button>
                                );
                            })}
                        </div>
                    </div>

                    <div className="space-y-2">
                        <label className="block text-xs font-semibold text-slate-600  mb-2 ml-1">Nội dung</label>
                        <textarea
                            ref={txContentRef}
                            required
                            className="w-full bg-slate-50 border border-slate-100 rounded-xl px-4 py-3 outline-none focus:ring-2 focus:ring-blue-500/10 focus:border-blue-500 focus:bg-white transition-all text-sm font-medium text-slate-800 placeholder:text-slate-300 shadow-inner min-h-[88px] resize-none underline-none sm:min-h-[120px]"
                            value={txFormData.content}
                            onChange={e => setTxFormData({ ...txFormData, content: e.target.value })}
                        />
                    </div>

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                        <div className="space-y-2">
                            <label className="block text-xs font-semibold text-slate-600  ml-1">Số tiền gốc</label>
                            <div className="relative group">
                                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400 font-bold text-sm">đ</div>
                                <input
                                    required
                                    className="w-full bg-slate-50 border border-slate-100 rounded-xl pl-9 pr-3 py-2.5 outline-none focus:ring-2 focus:ring-blue-500/10 focus:border-blue-500 focus:bg-white transition-all text-sm font-semibold text-slate-800 shadow-inner"
                                    value={formatMoneyComma(txFormData.amount)}
                                    onChange={e => {
                                        const val = e.target.value.replace(/,/g, '');
                                        if (/^\d*$/.test(val)) setTxFormData({ ...txFormData, amount: val });
                                    }}
                                />
                            </div>
                        </div>
                        <div className="space-y-2">
                            <label className="block text-xs font-semibold text-slate-600  ml-1">Ngày giao dịch</label>
                            <DateInput
                                required
                                className="w-full bg-slate-50 border border-slate-100 rounded-xl px-3 py-2.5 outline-none focus:ring-2 focus:ring-blue-500/10 focus:border-blue-500 focus:bg-white transition-all text-sm font-medium text-slate-800 shadow-inner"
                                value={txFormData.transaction_date}
                                onChange={e => setTxFormData({ ...txFormData, transaction_date: e.target.value })}
                            />
                        </div>
                    </div>

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                        <div className="space-y-2">
                            <label className="block text-xs font-semibold text-slate-600  ml-1">Trạng thái</label>
                            <StatusDropdown
                                value={txFormData.status}
                                onChange={(next) => setTxFormData({ ...txFormData, status: next })}
                            />
                        </div>
                        {txFormData.status === 'PAID' && (
                            <div className="space-y-2 animate-in slide-in-from-top-2 duration-300">
                                <label className="block text-xs font-semibold text-slate-600  ml-1">Ngày thanh toán</label>
                                <DateInput
                                    required
                                    className="w-full bg-slate-50 border border-slate-100 rounded-xl px-3 py-2.5 outline-none focus:ring-2 focus:ring-blue-500/10 focus:border-blue-500 focus:bg-white transition-all text-sm font-medium text-slate-800 shadow-inner"
                                    value={txFormData.closed_at}
                                    onChange={e => setTxFormData({ ...txFormData, closed_at: e.target.value })}
                                />
                            </div>
                        )}
                    </div>
                </form>
            </AppModal>

            {/* Transaction Image Viewer (lazy-load on click) */}
            {/* Transaction Image Viewer (lazy-load on click) */}
            <AppModal
                isOpen={isTxImageModalOpen}
                onClose={handleCloseTxImage}
                size="4xl"
                z={70}
                title="Ảnh giao dịch"
                icon={<div className="shrink-0 rounded-xl bg-blue-50 p-2 text-blue-600"><ImageIcon size={22} /></div>}
                bodyClassName="bg-slate-50"
            >
                {txImageLoading && (
                    <div className="flex min-h-[280px] items-center justify-center text-slate-400">
                        <div className="text-sm font-medium">Đang tải ảnh…</div>
                    </div>
                )}

                {!txImageLoading && txImageError && (
                    <div className="flex min-h-[280px] items-center justify-center">
                        <div className="text-sm font-medium text-slate-500">{txImageError}</div>
                    </div>
                )}

                {!txImageLoading && !txImageError && txImageUrl && (
                    <div className="flex items-center justify-center">
                        <img
                            src={txImageUrl}
                            alt="Ảnh giao dịch"
                            className="w-auto max-w-full rounded-2xl border border-slate-200 shadow-sm"
                        />
                    </div>
                )}
            </AppModal>

            <DeleteConfirmationModal
                isOpen={isTxDeleteModalOpen}
                onClose={() => setIsTxDeleteModalOpen(false)}
                onConfirm={handleTxDeleteConfirm}
                title="Xóa Giao Dịch"
                warningMessage="Hành động này không thể hoàn tác. Bạn có chắc chắn muốn xóa giao dịch này?"
                isDeleting={deleteTxMutation.isPending}
            />

            <DeleteConfirmationModal
                isOpen={isDeleteModalOpen}
                onClose={() => setIsDeleteModalOpen(false)}
                onConfirm={handleDeleteConfirm}
                title="Xóa Khách Hàng"
                warningMessage="CẢNH BÁO: Hành động này sẽ xóa khách hàng và TOÀN BỘ lịch sử giao dịch liên quan. Không thể hoàn tác!"
                isDeleting={deleteMutation.isPending}
            />

            {customersError ? (
                <ErrorStates.Network
                    onRetry={refetchCustomers}
                    error={customersError}
                    showDetails={true}
                />
            ) : isLoadingCustomers ? (
                <SkeletonTable rows={8} columns={3} />
            ) : !customers?.length ? (
                <EmptyStates.NoCustomers
                    action={() => setIsOpen(true)}
                    actionLabel="Thêm khách hàng đầu tiên"
                />
            ) : shownCustomers.length === 0 ? (
                <EmptyStates.NoResults
                    action={() => { setSearchTerm(''); setDebtFilter('ALL'); }}
                    actionLabel="Xóa bộ lọc"
                />
            ) : (
                <ul className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-white lg:grid lg:grid-cols-2 lg:gap-4 lg:divide-y-0 lg:overflow-visible lg:border-0 lg:bg-transparent xl:grid-cols-3">
                    {shownCustomers.map(c => (
                        <CustomerCard key={c._id} customer={c} onHistory={handleOpenHistory} onEdit={handleEdit} />
                    ))}
                </ul>
            )}
        </div>
    );
}
