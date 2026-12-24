import useScrollLock from '../hooks/useScrollLock';
import React, { useState, useRef, useEffect, useEffectEvent, useCallback } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { getTransactions, createTransaction, updateTransaction, getCustomers, getInterestConfigs, createCustomer, uploadTransactionImage, fetchTransactionImageBlob, deleteTransactionImage, deleteTransactionsSecure } from '../services/api';
import { Search, X, ChevronLeft, ChevronRight, Check, Clock, User, UserPlus, ArrowUpDown, Camera, Image as ImageIcon, Loader2, ZoomIn, ZoomOut, RotateCw, Download, FileDown, RefreshCw, Columns3, Highlighter, Eye } from 'lucide-react';
import { clsx } from 'clsx';
import TransactionFields from '../components/TransactionFields';
import DateRangeFilter from '../components/DateRangeFilter';
import ChecklistMenu from '../components/ChecklistMenu';
import SelectMenu from '../components/SelectMenu';
import { formatDate, todayYmd } from '../utils/dateUtils';
import { isNativeApp, saveFile } from '../utils/saveFile';
import { useToast } from '../context/ToastContext';
import { getApiErrorMessage } from '../utils/errorMessage';
import { useAuth } from '../context/AuthContext';
import DeleteConfirmationModal from '../components/DeleteConfirmationModal';
import { SkeletonTable } from '../components/SkeletonLoader';
import { ErrorStates } from '../components/ErrorState';
import { registerOverlay } from '../utils/a11y';
import { trapFocus } from '../utils/focusTrap';
import { handleComboboxKeyboard } from '../utils/keyboardNav';
import Avatar from '../components/Avatar';
import TxStatusBadge from '../components/TxStatusBadge';
import AppModal from '../components/AppModal';
import Button from '../components/Button';
import CarryOverModal from '../components/CarryOverModal';
import { asSettled, interestMonths, interestPeriod, txBalance } from '../utils/txBalance';
import { isSameName, smartSearch } from '../utils/smartSearch';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function fetchImageBlobWithRetry(id, { retries = 4, baseDelayMs = 350 } = {}) {
    let lastError;
    for (let attempt = 0; attempt <= retries; attempt++) {
        try {
            return await fetchTransactionImageBlob(id);
        } catch (e) {
            lastError = e;
            const status = e?.response?.status;
            // 404 can happen briefly right after Drive upload; 502 may happen while backend retries Drive.
            const retryable = status === 404 || status === 502;
            if (!retryable || attempt === retries) throw e;
            await sleep(baseDelayMs * Math.pow(2, attempt));
        }
    }
    throw lastError;
}

/** id khi API trả `id` hoặc `_id` */
function getCustomerKey(c) {
    if (!c) return '';
    return c.id ?? c._id ?? '';
}

function findCustomerById(customers, rawId) {
    if (rawId == null || rawId === '' || !customers?.length) return undefined;
    const s = String(rawId);
    return customers.find((x) => String(getCustomerKey(x)) === s);
}

const searchCustomers = (customers, query) => smartSearch(customers, query, (c) => [c.name, c.contact_info]);

function resolveCustomerName(customers, tx) {
    const cid = tx.customer_id ?? tx.customer?.id ?? tx.customer;
    return findCustomerById(customers, cid)?.name ?? 'Không xác định';
}

const TX_PAGE_SIZE_STORAGE_KEY = 'fa-transactions-page-size';
const TX_PAGE_SIZE_OPTIONS = [10, 25, 50, 100];
const TX_PAGE_SIZE_MAX = 500;

function readStoredTxPageSize() {
    try {
        const raw = localStorage.getItem(TX_PAGE_SIZE_STORAGE_KEY);
        const n = parseInt(raw, 10);
        return n >= 1 && n <= TX_PAGE_SIZE_MAX ? n : 25;
    } catch {
        return 25;
    }
}

const TX_HIDDEN_COLUMNS_STORAGE_KEY = 'fa-transactions-hidden-columns-v2';

/** Các cột ẩn khi người dùng chưa tự chọn. Thẻ trên điện thoại và tablet vẫn hiện trạng thái. */
const defaultHiddenColumns = () => ['rate', 'months', 'actions', ...(window.matchMedia('(min-width: 80rem)').matches ? ['status'] : [])];

const TX_HIGHLIGHT_STORAGE_KEY = 'fa-transactions-highlight';
const TX_COLUMN_WIDTHS_STORAGE_KEY = 'fa-transactions-column-widths';
const TX_MONEY_COLUMNS = new Set(['principal', 'interest', 'total']);
const TX_COL_MAX_WIDTH = 640;

/** Tay kéo ở mép phải tiêu đề cột: kéo để đổi độ rộng, mũi tên trái/phải để chỉnh từng bước, bấm đúp để về mặc định. */
function ColumnResizer({ label, minWidth = 56, width, onResize, onReset }) {
    const start = (e) => {
        e.preventDefault();
        const handle = e.currentTarget;
        const th = handle.parentElement;
        const startX = e.clientX;
        const startW = th.getBoundingClientRect().width;
        const prevUserSelect = document.body.style.userSelect;
        const prevCursor = document.body.style.cursor;
        document.body.style.userSelect = 'none';
        document.body.style.cursor = 'col-resize';
        try {
            handle.setPointerCapture?.(e.pointerId);
        } catch {
            /* ignore */
        }
        const move = (ev) => onResize(startW + ev.clientX - startX, false);
        const finish = (ev) => {
            window.removeEventListener('pointermove', move);
            window.removeEventListener('pointerup', finish);
            window.removeEventListener('pointercancel', finish);
            document.body.style.userSelect = prevUserSelect;
            document.body.style.cursor = prevCursor;
            try {
                handle.releasePointerCapture?.(e.pointerId);
            } catch {
                /* ignore */
            }
            onResize(startW + ev.clientX - startX, true);
        };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', finish);
        window.addEventListener('pointercancel', finish);
    };
    const key = (e) => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        e.preventDefault();
        const w = e.currentTarget.parentElement.getBoundingClientRect().width;
        onResize(w + (e.key === 'ArrowRight' ? 16 : -16), true);
    };
    return (
        <span
            role="separator"
            aria-orientation="vertical"
            aria-label={`Đổi độ rộng cột ${label}`}
            aria-valuemin={minWidth}
            aria-valuemax={TX_COL_MAX_WIDTH}
            aria-valuenow={width || undefined}
            tabIndex={0}
            onPointerDown={start}
            onKeyDown={key}
            onDoubleClick={onReset}
            title="Kéo để đổi độ rộng, bấm đúp để đặt lại"
            className="absolute inset-y-1 -right-1 z-[1] w-3 cursor-col-resize touch-none after:absolute after:inset-y-0 after:right-1 after:w-0.5 after:rounded-full after:bg-transparent hover:after:bg-blue-400 focus-visible:outline-none focus-visible:after:bg-blue-500"
        />
    );
}

/** Đọc danh sách id đã lưu trên trình duyệt, chưa có thì dùng mặc định. */
function readStoredIds(key, fallback) {
    try {
        const ids = JSON.parse(localStorage.getItem(key));
        return Array.isArray(ids) ? ids : fallback;
    } catch {
        return fallback;
    }
}

function storeIds(key, ids) {
    try {
        localStorage.setItem(key, JSON.stringify(ids));
    } catch {
        /* ignore */
    }
}

const TX_STATUS_OPTIONS = [
    { value: 'ALL', label: 'Tất cả' },
    { value: 'OPEN', label: 'Chưa trả' },
    { value: 'PAID', label: 'Đã trả' },
];

/** Màu tô dòng theo trạng thái giao dịch. */
const TX_HIGHLIGHTS = [
    { id: 'PAID', label: 'Đã trả', swatch: 'bg-green-200', rowClass: 'bg-green-100 hover:bg-green-200/70' },
    { id: 'OPEN', label: 'Chưa trả', swatch: 'bg-yellow-200', rowClass: 'bg-yellow-100 hover:bg-yellow-200/70' },
];


/** Các cột của bảng giao dịch, theo thứ tự hiển thị. */
const TX_COLUMNS = [
    { id: 'date', header: 'Ngày', cellClass: 'font-mono tabular-nums text-slate-600', cell: ({ tx }) => formatDate(tx.transaction_date) },
    {
        id: 'customer', header: 'Khách hàng', cellClass: 'max-w-[14rem]',
        cell: ({ customerName, open }) => (
            <button type="button" className="max-w-full truncate text-left font-semibold text-slate-800" aria-label={`Xem giao dịch của ${customerName}`} onClick={open}>{customerName}</button>
        ),
    },
    {
        id: 'content', header: 'Nội dung', cellClass: 'w-1/4 min-w-40 whitespace-normal',
        cell: ({ tx }) => (
            <>
                <p className="line-clamp-3 whitespace-pre-line break-words" title={tx.content?.trim()}>{tx.content?.trim() || '—'}</p>
                {tx.carried_from && <p className="mt-0.5 text-xs font-medium text-slate-500">Từ năm {tx.carried_from.split('/')[0]}</p>}
            </>
        ),
    },
    { id: 'principal', header: 'Gốc', align: 'text-right', cellClass: 'font-mono tabular-nums text-slate-700', cell: ({ balance }) => balance.principal.toLocaleString('vi-VN') },
    { id: 'rate', header: 'Lãi suất', align: 'text-center', cellClass: 'font-mono tabular-nums text-slate-700', cell: ({ tx }) => `${Number(tx.interest_rate_snapshot || 0).toLocaleString('vi-VN')}%` },
    { id: 'months', header: 'Số tháng', align: 'text-center', cellClass: 'font-mono tabular-nums text-slate-700', cell: ({ tx }) => interestMonths(tx).toLocaleString('vi-VN') },
    { id: 'interest', header: 'Tiền lãi', align: 'text-right', cellClass: 'font-mono tabular-nums text-amber-800', cell: ({ balance }) => balance.interest.toLocaleString('vi-VN') },
    {
        id: 'total', header: 'Tổng cộng', align: 'text-right', cellClass: 'font-mono font-bold tabular-nums text-blue-700',
        cell: ({ tx, balance: { total, prepaid } }) => (
            <>
                {total.toLocaleString('vi-VN')}
                {prepaid.total > 0 && (tx.status !== 'PAID' || tx.balance?.settled) && <span className="block font-sans text-xs font-medium text-emerald-700">Đã trả trước {prepaid.total.toLocaleString('vi-VN')}</span>}
            </>
        ),
    },
    { id: 'status', header: 'Trạng thái', align: 'text-center', cell: ({ tx }) => <TxStatusBadge paid={tx.status === 'PAID'} /> },
    {
        id: 'actions', header: 'Thao tác', align: 'text-center', cellClass: 'w-px !p-0',
        cell: ({ open, edit, remove }) => (
            <div className="flex justify-center px-1 py-1" onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
                <Button iconOnly look="neutral" icon={Eye} aria-label="Xem" onClick={open} />
                <Button iconOnly action="edit" onClick={edit} />
                {remove && <Button iconOnly action="delete" onClick={remove} />}
            </div>
        ),
    },
];

export default function Transactions() {
    const [hiddenColumns, setHiddenColumns] = useState(() => readStoredIds(TX_HIDDEN_COLUMNS_STORAGE_KEY, defaultHiddenColumns()));
    const visibleColumns = TX_COLUMNS.filter((col) => !hiddenColumns.includes(col.id));
    const isVisible = (id) => !hiddenColumns.includes(id);
    const [columnWidths, setColumnWidths] = useState(() => {
        try {
            const v = JSON.parse(localStorage.getItem(TX_COLUMN_WIDTHS_STORAGE_KEY));
            return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
        } catch {
            return {};
        }
    });
    const minWidthOf = (id) => (TX_MONEY_COLUMNS.has(id) ? 88 : 56);
    const changeColumnWidth = (id, width, save) => setColumnWidths((prev) => {
        const next = { ...prev };
        if (width == null) delete next[id];
        else next[id] = Math.min(TX_COL_MAX_WIDTH, Math.max(minWidthOf(id), Math.round(width)));
        if (save) storeIds(TX_COLUMN_WIDTHS_STORAGE_KEY, next);
        return next;
    });
    const resetAllColumnWidths = () => {
        setColumnWidths({});
        storeIds(TX_COLUMN_WIDTHS_STORAGE_KEY, {});
    };
    const hasCustomColumnWidths = Object.keys(columnWidths).length > 0;
    const widthStyle = (id) => columnWidths[id] && { width: columnWidths[id], minWidth: columnWidths[id], maxWidth: columnWidths[id] };
    const changeVisibleColumns = (visibleIds) => {
        const ids = TX_COLUMNS.map((col) => col.id).filter((id) => !visibleIds.includes(id));
        setHiddenColumns(ids);
        storeIds(TX_HIDDEN_COLUMNS_STORAGE_KEY, ids);
    };
    const [highlighted, setHighlighted] = useState(() => readStoredIds(TX_HIGHLIGHT_STORAGE_KEY, []));
    const highlightClass = (tx) => highlighted.includes(tx.status) && TX_HIGHLIGHTS.find((h) => h.id === tx.status)?.rowClass;
    const changeHighlighted = (ids) => {
        setHighlighted(ids);
        storeIds(TX_HIGHLIGHT_STORAGE_KEY, ids);
    };
    const queryClient = useQueryClient();
    const { showToast } = useToast();
    const { user, triggerBatchExport, isBackingUp } = useAuth();
    const isAdmin = user?.role === 'ADMIN';
    const listRef = useRef(null);
    const location = useLocation();
    const navigate = useNavigate();
    // Lối tắt "Giao dịch" ở trang Tổng quan mở thẳng form tạo mới
    const [isOpen, setIsOpen] = useState(() => Boolean(location.state?.create));
    useEffect(() => {
        if (location.state?.create) navigate('.', { replace: true, state: null });
    }, [location.state, navigate]);
    const [isCarryOverOpen, setIsCarryOverOpen] = useState(false);
    const [editingId, setEditingId] = useState(null);
    const [editingHasImage, setEditingHasImage] = useState(false);
    const [txImageUrl, setTxImageUrl] = useState(null);
    const [txImageLoading, setTxImageLoading] = useState(false);
    const [txImageError, setTxImageError] = useState('');
    const [pendingUploadFile, setPendingUploadFile] = useState(null);
    const [isImageDetailOpen, setIsImageDetailOpen] = useState(false);
    const [isDeleteImageModalOpen, setIsDeleteImageModalOpen] = useState(false);
    const [isImagePickerOpen, setIsImagePickerOpen] = useState(false);
    const [customerSearchTerm, setCustomerSearchTerm] = useState('');
    const [selectedCustomerId, setSelectedCustomerId] = useState('');
    const [startDate, setStartDate] = useState('');
    const [endDate, setEndDate] = useState('');

    const [txPage, setTxPage] = useState(1);
    const [txPageSize, setTxPageSize] = useState(readStoredTxPageSize);

    // Customer Combobox State
    const [customerSearch, setCustomerSearch] = useState('');
    const [isComboboxOpen, setIsComboboxOpen] = useState(false);
    const [highlightedIndex, setHighlightedIndex] = useState(-1);
    const comboboxRef = useRef(null);

    // Filter Combobox State
    const [isFilterComboboxOpen, setIsFilterComboboxOpen] = useState(false);
    const [highlightedFilterIndex, setHighlightedFilterIndex] = useState(-1);
    const filterComboboxRef = useRef(null);

    const quickCreateNameRef = useRef(null);
    const fileInputRef = useRef(null);
    const fileUploadInputRef = useRef(null);

    // Quick Create Customer State
    const [isQuickCreateOpen, setIsQuickCreateOpen] = useState(false);
    const [newCustomerName, setNewCustomerName] = useState('');
    const [newCustomerContact, setNewCustomerContact] = useState('');
    const [createAnother, setCreateAnother] = useState(false);

    // Form State
    const [formData, setFormData] = useState({
        customer_id: '',
        type: '',
        amount: '',
        content: '',
        transaction_date: todayYmd(),
        status: 'OPEN',
        closed_at: todayYmd()
    });

    // Queries
    const { data: customers } = useQuery({ queryKey: ['customers'], queryFn: getCustomers });
    const { data: configs } = useQuery({ queryKey: ['interest-configs'], queryFn: getInterestConfigs });

    const { data: rawTransactions, isLoading: isLoadingTransactions, error: transactionsError, refetch: refetchTransactions } = useQuery({
        queryKey: ['transactions', startDate, endDate],
        queryFn: () => getTransactions(undefined, startDate || undefined, endDate || undefined),
        staleTime: 60_000,
        retry: 1
    });

    // Default Sort: Newest to Oldest (Date Descending)
    const sortedTransactions = React.useMemo(() => {
        if (!rawTransactions) return [];
        return [...rawTransactions].sort((a, b) => {
            const ta = new Date(a.transaction_date).getTime();
            const tb = new Date(b.transaction_date).getTime();
            const na = Number.isFinite(ta) ? ta : 0;
            const nb = Number.isFinite(tb) ? tb : 0;
            return nb - na;
        });
    }, [rawTransactions]);

    // Filtering (mọi bộ lọc trừ trạng thái — để chip trạng thái đếm được số lượng)
    const scopedTransactions = React.useMemo(() => {
        let result = sortedTransactions;

        if (customerSearchTerm) {
            const matchedIds = new Set(searchCustomers(customers, customerSearchTerm).map((c) => String(getCustomerKey(c))));
            result = result.filter((t) => matchedIds.has(String(t.customer_id || t.customer?.id || t.customer)));
        }

        if (selectedCustomerId) {
            const sid = String(selectedCustomerId);
            result = result.filter((t) => {
                const cid = t.customer_id || t.customer?.id || t.customer;
                return String(cid ?? '') === sid;
            });
        }

        if (startDate) {
            const startMs = new Date(startDate).getTime();
            if (Number.isFinite(startMs)) {
                result = result.filter((t) => {
                    const tt = new Date(t.transaction_date).getTime();
                    return Number.isFinite(tt) && tt >= startMs;
                });
            }
        }
        if (endDate) {
            const endMs = new Date(endDate).getTime();
            if (Number.isFinite(endMs)) {
                result = result.filter((t) => {
                    const tt = new Date(t.transaction_date).getTime();
                    return Number.isFinite(tt) && tt <= endMs;
                });
            }
        }

        return result;
    }, [sortedTransactions, customers, customerSearchTerm, selectedCustomerId, startDate, endDate]);

    const [statusFilter, setStatusFilter] = useState('ALL');
    const statusCounts = React.useMemo(() => {
        const open = scopedTransactions.filter((t) => t.status === 'OPEN').length;
        return { ALL: scopedTransactions.length, OPEN: open, PAID: scopedTransactions.length - open };
    }, [scopedTransactions]);
    const filteredTransactions = React.useMemo(
        () => (statusFilter === 'ALL' ? scopedTransactions : scopedTransactions.filter((t) => t.status === statusFilter)),
        [scopedTransactions, statusFilter]
    );

    const totalFilteredCount = filteredTransactions.length;
    const totalTxPages = Math.max(1, Math.ceil(totalFilteredCount / txPageSize));

    React.useEffect(() => {
        setTxPage(1);
    }, [customerSearchTerm, selectedCustomerId, startDate, endDate, statusFilter]);

    React.useEffect(() => {
        if (txPage > totalTxPages) setTxPage(totalTxPages);
    }, [txPage, totalTxPages]);

    const paginatedTransactions = React.useMemo(() => {
        const start = (txPage - 1) * txPageSize;
        return filteredTransactions.slice(start, start + txPageSize);
    }, [filteredTransactions, txPage, txPageSize]);

    /* Bấm thẻ / dòng → hộp chi tiết (bottom sheet trên phone, dialog rộng từ 640px) */
    const [selectedTxId, setSelectedTxId] = useState(null);
    const selectedTx = sortedTransactions.find((t) => t._id === selectedTxId) ?? null;

    /* Chỉ tính các khoản còn trong bộ lọc, để không xóa nhầm khoản đang bị ẩn */
    const [checkedIds, setCheckedIds] = useState([]);
    const checkedTxs = filteredTransactions.filter((t) => checkedIds.includes(t._id));
    const checkedOnPage = paginatedTransactions.filter((t) => checkedIds.includes(t._id)).length;
    const toggleChecked = (ids, checked) => setCheckedIds((prev) => [...prev.filter((id) => !ids.includes(id)), ...(checked ? ids : [])]);

    const monthGroups = React.useMemo(() => {
        const groups = [];
        for (const tx of paginatedTransactions) {
            const d = new Date(tx.transaction_date);
            const key = `${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
            if (groups.at(-1)?.key !== key) groups.push({ key, items: [], total: 0 });
            const g = groups.at(-1);
            g.items.push(tx);
            g.total += txBalance(asSettled(tx)).total;
        }
        return groups;
    }, [paginatedTransactions]);

    const txRangeFrom = totalFilteredCount === 0 ? 0 : (txPage - 1) * txPageSize + 1;
    const txRangeTo = Math.min(txPage * txPageSize, totalFilteredCount);

    const [customPageSize, setCustomPageSize] = useState(false);

    /** Áp dụng số dòng/trang người dùng tự nhập (1 tới TX_PAGE_SIZE_MAX), rồi trở lại ô chọn. */
    const commitCustomPageSize = (raw) => {
        const n = parseInt(raw, 10);
        if (n >= 1 && n !== txPageSize) setTxPageSizeAndPersist(Math.min(n, TX_PAGE_SIZE_MAX));
        setCustomPageSize(false);
    };

    const setTxPageSizeAndPersist = (size) => {
        setTxPageSize(size);
        try {
            localStorage.setItem(TX_PAGE_SIZE_STORAGE_KEY, String(size));
        } catch {
            /* ignore */
        }
        setTxPage(1);
    };

    // Define handleClose before useEffect that uses it
    const handleClose = useCallback(() => {
        setIsOpen(false);
        setEditingId(null);
        setEditingHasImage(false);
        setTxImageLoading(false);
        setTxImageError('');
        setTxImageUrl(prev => {
            if (prev) URL.revokeObjectURL(prev);
            return null;
        });
        setPendingUploadFile(null); // Clear pending file on close
        setIsImageDetailOpen(false);
        setIsImagePickerOpen(false);
        setFormData({
            customer_id: '',
            type: '',
            amount: '',
            content: '',
            transaction_date: todayYmd(),
            status: 'OPEN',
            closed_at: todayYmd()
        });
        setCustomerSearch('');
    }, []);

    // Click outside to close comboboxes
    useEffect(() => {
        function handleClickOutside(event) {
            // Transaction Form Combobox
            if (comboboxRef.current && !comboboxRef.current.contains(event.target)) {
                setIsComboboxOpen(false);
                setHighlightedIndex(-1);
                // Reset search to selected customer name if invalid
                if (formData.customer_id) {
                    const selected = findCustomerById(customers, formData.customer_id);
                    if (selected && customerSearch !== selected.name) {
                        setCustomerSearch(selected.name);
                    }
                }
            }

            // Main Filter Combobox
            if (filterComboboxRef.current && !filterComboboxRef.current.contains(event.target)) {
                setIsFilterComboboxOpen(false);
                setHighlightedFilterIndex(-1);
            }
        }
        document.addEventListener("mousedown", handleClickOutside);
        return () => document.removeEventListener("mousedown", handleClickOutside);
    }, [customers, formData.customer_id, customerSearch]);

    // Auto-focus on name input in quick create modal
    useEffect(() => {
        if (isQuickCreateOpen && quickCreateNameRef.current) {
            const id = setTimeout(() => {
                quickCreateNameRef.current?.focus();
            }, 100);
            return () => clearTimeout(id);
        }
        return undefined;
    }, [isQuickCreateOpen]);

    const invalidateTxRelated = () => {
        queryClient.invalidateQueries({ queryKey: ['transactions'] });
        queryClient.invalidateQueries({ queryKey: ['customers'] });
        queryClient.invalidateQueries({ queryKey: ['debt-report'] });
        queryClient.invalidateQueries({ queryKey: ['overview-summary'] });
    };

    const uploadImageMutation = useMutation({
        mutationFn: ({ id, file }) => uploadTransactionImage(id, file),
        onSuccess: async (data, variables) => {
            queryClient.invalidateQueries({ queryKey: ['transactions'] });
            setEditingHasImage(true);
            // Refresh image url
            try {
                const blob = await fetchImageBlobWithRetry(variables.id);
                const nextUrl = URL.createObjectURL(blob);
                setTxImageUrl(prev => {
                    if (prev) URL.revokeObjectURL(prev);
                    return nextUrl;
                });
            } catch (error) {
                console.warn('Failed to refresh image immediately:', error?.response?.status || error?.message);
            }
            showToast('Thành công', 'Đổi ảnh thành công', 'success');
        },
        onError: (error) => {
            const msg = getApiErrorMessage(error, 'Upload ảnh chứng từ');
            setTxImageError(msg);
            showToast('Lỗi', msg, 'error');
        }
    });

    const handleSelectedImageFile = (file) => {
        if (!file) return;
        setTxImageError('');

        if (file.size > 5 * 1024 * 1024) {
            const msg = 'Ảnh quá lớn (>5MB). Vui lòng chọn ảnh nhỏ hơn.';
            setTxImageError(msg);
            showToast('Cảnh báo', msg, 'warning');
            return;
        }

        if (editingId) {
            uploadImageMutation.mutate({ id: editingId, file });
        } else {
            // Create mode: store file to upload later
            setPendingUploadFile(file);
            // Preview immediatly
            setTxImageUrl(prev => {
                if (prev) URL.revokeObjectURL(prev);
                return URL.createObjectURL(file);
            });
            setIsImageDetailOpen(true);
        }
    };

    const pickFromCamera = () => {
        fileInputRef.current?.click();
    };
    const pickFromFile = () => {
        fileUploadInputRef.current?.click();
    };

    const deleteImageMutation = useMutation({
        mutationFn: () => deleteTransactionImage(editingId),
        onSuccess: () => {
            setTxImageUrl(null);
            setIsImageDetailOpen(false);
            setIsDeleteImageModalOpen(false);
            setEditingHasImage(false);
            queryClient.invalidateQueries({ queryKey: ['transactions'] });
            showToast('Thành công', 'Xóa ảnh thành công', 'success');
        },
        onError: (error) => showToast('Lỗi', getApiErrorMessage(error, 'Xóa ảnh chứng từ'), 'error')
    });

    const createMutation = useMutation({
        mutationFn: (data) => {
            const payload = { ...data };
            if ('amount' in payload) {
                payload.amount = parseFloat(payload.amount);
            }
            return createTransaction(payload);
        },
        onSuccess: (newTx) => {
            const txId = newTx.id || newTx._id;

            // Should we upload image?
            if (pendingUploadFile && txId) {
                uploadImageMutation.mutate({ id: txId, file: pendingUploadFile }, {
                    onSuccess: () => {
                        invalidateTxRelated();
                        showToast('Thành công', 'Đã tạo giao dịch và upload ảnh', 'success');
                        if (createAnother) {
                            setFormData(prev => ({
                                ...prev,
                                type: '',
                                amount: '',
                                content: '',
                                transaction_date: todayYmd(),
                                status: 'OPEN',
                                closed_at: todayYmd()
                            }));
                            setPendingUploadFile(null);
                            setTxImageUrl(null);
                        } else {
                            handleClose();
                        }
                    },
                    onError: (err) => {
                        invalidateTxRelated();
                        const msg = getApiErrorMessage(err, 'Upload ảnh sau khi tạo giao dịch');
                        showToast('Cảnh báo', `Giao dịch đã tạo nhưng ảnh chưa lên máy chủ: ${msg}`, 'warning');
                        if (!createAnother) handleClose();
                    }
                });
            } else {
                invalidateTxRelated();
                showToast('Thành công', 'Đã tạo giao dịch', 'success');

                if (createAnother) {
                    setFormData(prev => ({
                        ...prev,
                        type: '',
                        amount: '',
                        content: '',
                        transaction_date: todayYmd(),
                        status: 'OPEN',
                        closed_at: todayYmd()
                    }));
                    setPendingUploadFile(null);
                    setTxImageUrl(null);
                } else {
                    handleClose();
                }
            }
        },
        onError: (err) => {
            showToast('Lỗi', getApiErrorMessage(err, 'Tạo giao dịch'), 'error');
        }
    });

    const updateMutation = useMutation({
        mutationFn: ({ id, data }) => {
            const payload = { ...data };
            // Only coerce/override amount when caller provides it.
            // This avoids sending amount=NaN when updating only status/closed_at.
            if ('amount' in payload) {
                payload.amount = parseFloat(payload.amount);
            }
            return updateTransaction(id, payload);
        },
        onSuccess: () => {
            invalidateTxRelated();
            handleClose();
            showToast('Thành công', 'Đã cập nhật giao dịch', 'success');
        },
        onError: (err) => {
            showToast('Lỗi', getApiErrorMessage(err, 'Cập nhật giao dịch'), 'error');
        }
    });

    const createCustomerMutation = useMutation({
        mutationFn: createCustomer,
        onSuccess: (newCustomer) => {
            queryClient.invalidateQueries({ queryKey: ['customers'] });
            queryClient.invalidateQueries({ queryKey: ['debt-report'] });
            queryClient.invalidateQueries({ queryKey: ['overview-summary'] });
            // Auto Select New Customer
            setFormData(prev => ({ ...prev, customer_id: newCustomer.id }));
            setCustomerSearch(newCustomer.name);
            setIsQuickCreateOpen(false);
            setNewCustomerName('');
            setNewCustomerContact('');
            showToast('Thành công', `Đã thêm khách hàng "${newCustomerName}"`, 'success');
        },
        onError: (err) => {
            showToast('Lỗi', getApiErrorMessage(err, 'Tạo khách hàng nhanh từ form giao dịch'), 'error');
        }
    });



    const handleEdit = useCallback((tx) => {
        setEditingId(tx._id);
        // Thiếu field → coi như KHÔNG có ảnh. Adapter Firestore không áp default
        // của schema Mongoose, nên giao dịch vừa tạo không có image_drive_file_id;
        // mặc định "có ảnh" làm icon sáng rồi bấm vào thì lỗi tải ảnh.
        setEditingHasImage(Boolean(tx.image_drive_file_id));
        // Do not auto-load image when opening edit modal. Only load when user clicks view.
        setTxImageLoading(false);
        setTxImageError('');
        setTxImageUrl(prev => {
            if (prev) URL.revokeObjectURL(prev);
            return null;
        });
        const customerId = tx.customer_id || tx.customer?.id || tx.customer;
        const selectedCustomer = findCustomerById(customers, customerId);

        setFormData({
            customer_id: customerId,
            type: tx.type,
            amount: tx.amount,
            content: tx.content,
            transaction_date: (tx.transaction_date || '').split('T')[0],
            status: tx.status,
            closed_at: tx.closed_at
                ? String(tx.closed_at).split('T')[0]
                : todayYmd()
        });
        setCustomerSearch(selectedCustomer ? selectedCustomer.name : '');
        setIsOpen(true);
    }, [customers]);

    // Lazy-load image ONLY when user opens the viewer.
    useEffect(() => {
        let cancelled = false;

        async function loadImageForViewer() {
            if (!isOpen || !editingId) return;
            if (!isImageDetailOpen) return;
            if (!editingHasImage) return;
            if (txImageUrl) return; // already loaded (or create-mode preview)

            setTxImageError('');
            setTxImageLoading(true);
            try {
                const blob = await fetchImageBlobWithRetry(editingId);
                if (cancelled) return;
                const url = URL.createObjectURL(blob);
                setTxImageUrl(url);
            } catch (e) {
                const status = e?.response?.status;
                if (status === 404) {
                    setEditingHasImage(false);
                    setTxImageError('Giao dịch chưa có ảnh');
                } else {
                    setTxImageError(getApiErrorMessage(e, 'Tải ảnh chứng từ'));
                }
            } finally {
                if (!cancelled) setTxImageLoading(false);
            }
        }

        loadImageForViewer();

        return () => {
            cancelled = true;
        };
    }, [isOpen, editingId, editingHasImage, isImageDetailOpen, txImageUrl]);

    useEffect(() => {
        return () => {
            if (txImageUrl) URL.revokeObjectURL(txImageUrl);
        };
    }, [txImageUrl]);

    // Delete Logic
    const [deleteIds, setDeleteIds] = useState([]);
    const deleteMutation = useMutation({
        mutationFn: ({ ids, pin }) => deleteTransactionsSecure(ids, pin),
        onSuccess: (_, { ids }) => {
            invalidateTxRelated();
            setDeleteIds([]);
            toggleChecked(ids, false);
            handleClose();
            showToast('Thành công', ids.length > 1 ? `Đã xóa ${ids.length} giao dịch` : 'Đã xóa giao dịch', 'success');
        },
        onError: (err) => {
            // Keep modal open to retry pin
            showToast('Lỗi', getApiErrorMessage(err, 'Xóa giao dịch (xác thực PIN)'), 'error');
        }
    });

    const handleQuickCreateSubmit = (e) => {
        e.preventDefault();
        createCustomerMutation.mutate({
            name: newCustomerName,
            contact_info: newCustomerContact
        });
    };

    const handleSubmit = (e) => {
        e.preventDefault();

        // Validate amount
        const amount = parseFloat(formData.amount) || 0;
        if (!formData.amount || amount <= 0) {
            showToast('Lỗi', 'Số tiền phải lớn hơn 0', 'error');
            return;
        }
        if (amount > 999999999999) {
            showToast('Lỗi', 'Số tiền quá lớn (tối đa 999,999,999,999)', 'error');
            return;
        }

        // Validate customer
        if (!formData.customer_id) {
            showToast('Lỗi', 'Vui lòng chọn khách hàng', 'error');
            return;
        }

        // Validate content
        if (!formData.content || !formData.content.trim()) {
            showToast('Lỗi', 'Vui lòng nhập nội dung giao dịch', 'error');
            return;
        }

        // Validate dates
        if (formData.status === 'PAID') {
            const txDate = new Date(formData.transaction_date);
            const paidDate = new Date(formData.closed_at);
            if (isNaN(txDate.getTime())) {
                showToast('Lỗi', 'Ngày giao dịch không hợp lệ', 'error');
                return;
            }
            if (isNaN(paidDate.getTime())) {
                showToast('Lỗi', 'Ngày thanh toán không hợp lệ', 'error');
                return;
            }
            if (paidDate < txDate) {
                showToast('Lỗi', 'Ngày thanh toán không được nhỏ hơn ngày giao dịch', 'error');
                return;
            }
        }

        // Normalize data
        const normalizedData = {
            ...formData,
            amount: amount,
            content: formData.content.trim()
        };

        if (editingId) {
            updateMutation.mutate({ id: editingId, data: normalizedData });
        } else {
            createMutation.mutate(normalizedData);
        }
    };

    // Filter customers for combobox (memo: tránh tạo mảng mới mỗi lần parent re-render)
    const filteredCustomers = React.useMemo(
        () => searchCustomers(customers, customerSearch),
        [customers, customerSearch]
    );

    // Handle keyboard navigation in combobox
    const handleComboboxKeyDown = (event) => {
        if (!isComboboxOpen || !filteredCustomers) return;

        handleComboboxKeyboard(event, {
            items: filteredCustomers,
            selectedIndex: highlightedIndex,
            onSelect: (customer) => {
                const id = getCustomerKey(customer);
                setFormData((prev) => ({ ...prev, customer_id: id }));
                setCustomerSearch(customer.name ?? '');
                setIsComboboxOpen(false);
                setHighlightedIndex(-1);
            },
            onClose: () => {
                setIsComboboxOpen(false);
                setHighlightedIndex(-1);
            },
            onNavigate: (newIndex) => {
                setHighlightedIndex(newIndex);
            }
        });
    };


    const filteredCustomersForFilter = React.useMemo(
        () => searchCustomers(customers, customerSearchTerm),
        [customers, customerSearchTerm]
    );

    const handleFilterComboboxKeyDown = (event) => {
        if (!isFilterComboboxOpen || !filteredCustomersForFilter) return;

        handleComboboxKeyboard(event, {
            items: filteredCustomersForFilter,
            selectedIndex: highlightedFilterIndex,
            onSelect: (customer) => {
                setSelectedCustomerId(String(getCustomerKey(customer)));
                setCustomerSearchTerm(customer.name ?? '');
                setIsFilterComboboxOpen(false);
                setHighlightedFilterIndex(-1);
            },
            onClose: () => {
                setIsFilterComboboxOpen(false);
                setHighlightedFilterIndex(-1);
            },
            onNavigate: (newIndex) => {
                setHighlightedFilterIndex(newIndex);
            }
        });
    };

    const openCreate = () => {
        if (selectedCustomerId) {
            const selected = findCustomerById(customers, selectedCustomerId);
            if (selected) {
                setFormData((prev) => ({ ...prev, customer_id: getCustomerKey(selected) }));
                setCustomerSearch(selected.name ?? '');
            }
        }
        setIsOpen(true);
    };

    /** Sang trang khác và cuộn về đầu danh sách, vì nút chuyển trang nằm ở cuối. */
    const goToPage = (page) => {
        setTxPage(page);
        listRef.current?.scrollIntoView({ block: 'start', behavior: 'instant' });
    };

    return (
        <div className="space-y-4 lg:space-y-6">
            {/* Header Section */}
            <div className="space-y-0">
                <div className="space-y-3">
                    {/* Row 1: Title & Subtitle & Create Button */}
                    <div className="flex items-center gap-3">
                        <h1 className="flex-1 font-heading text-xl font-bold text-slate-900 md:text-2xl">Giao dịch</h1>
                        <Button icon={FileDown} loading={isBackingUp} onClick={() => triggerBatchExport()} className="max-lg:hidden" data-tour="tx-export">Xuất PDF</Button>
                        {isAdmin && <Button icon={RefreshCw} data-tour="tx-carry-over" onClick={() => setIsCarryOverOpen(true)} title="Kéo khoản chưa trả của năm trước sang năm này">Đồng bộ</Button>}
                        <Button action="add" onClick={openCreate} aria-label="Thêm giao dịch" className="btn-fab" />
                    </div>

                    {/* Row 2: Customer Search */}
                    <div className="filter-row">
                        <div className="relative min-w-0 flex-1 group" ref={filterComboboxRef}>
                            <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3 text-slate-400 transition-colors group-focus-within:text-blue-500">
                                <Search size={18} className="h-[18px] w-[18px] shrink-0" />
                            </div>
                            <input
                                type="text"
                                className="input-filter input-icon w-full pr-10"
                            value={customerSearchTerm}
                            onChange={e => {
                                setCustomerSearchTerm(e.target.value);
                                setIsFilterComboboxOpen(true);
                                setHighlightedFilterIndex(e.target.value.trim() ? 0 : -1);
                                if (selectedCustomerId) {
                                        setSelectedCustomerId('');
                                }
                            }}
                            onFocus={() => setIsFilterComboboxOpen(true)}
                            onKeyDown={handleFilterComboboxKeyDown}
                            placeholder="Tìm theo tên, số điện thoại, địa chỉ"
                        />
                            {customerSearchTerm ? (
                                <button
                                    type="button"
                                    onClick={() => {
                                        setCustomerSearchTerm('');
                                        setSelectedCustomerId('');
                                        setHighlightedFilterIndex(-1);
                                    }}
                                    className="filter-clear-btn absolute right-0 top-1/2 -translate-y-1/2"
                                    aria-label="Xóa tìm kiếm"
                                >
                                    <X size={18} />
                                </button>
                            ) : (
                                <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center pr-3 text-slate-400">
                                    <ArrowUpDown size={18} className="opacity-50" />
                                </div>
                            )}

                        {/* Filter Dropdown */}
                        {isFilterComboboxOpen && (
                            <div className="absolute z-[60] mt-2 w-full bg-white border border-slate-100 rounded-xl shadow-xl py-2 max-h-80 overflow-y-auto animate-in fade-in zoom-in-95 duration-200">
                                {filteredCustomersForFilter?.map((customer, index) => (
                                    <div
                                        key={getCustomerKey(customer) || `fc-${index}`}
                                        onClick={() => {
                                            setSelectedCustomerId(String(getCustomerKey(customer)));
                                            setCustomerSearchTerm(customer.name ?? '');
                                            setIsFilterComboboxOpen(false);
                                            setHighlightedFilterIndex(-1);
                                        }}
                                        className={clsx(
                                                "px-5 py-3.5 cursor-pointer flex items-center gap-3 transition-colors min-h-[44px]",
                                            highlightedFilterIndex === index ? "bg-blue-50" : "hover:bg-slate-50",
                                            String(selectedCustomerId) === String(getCustomerKey(customer)) && "bg-blue-50/50"
                                        )}
                                    >
                                            <div className="w-10 h-10 rounded-full bg-blue-100 text-blue-600 flex items-center justify-center shrink-0">
                                                <User size={20} />
                                        </div>
                                            <div className="flex-1 min-w-0">
                                                <p className="text-base font-medium text-slate-700 truncate">{customer.name}</p>
                                                {customer.contact_info && (
                                                    <p className="text-sm text-slate-400 truncate">{customer.contact_info}</p>
                                                )}
                                            </div>
                                            {String(selectedCustomerId) === String(getCustomerKey(customer)) && <Check size={20} className="shrink-0 text-blue-600" />}
                                        </div>
                                    ))}
                                    {filteredCustomersForFilter?.length === 0 && (
                                        <div className="px-4 py-3 text-slate-400 text-base text-center">
                                            Không tìm thấy khách hàng
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                    </div>

                    <div className="flex items-center gap-2">
                        <div className="-my-1.5 -ml-3 flex min-w-0 flex-1 gap-2 overflow-x-auto py-1.5 pl-3 sm:ml-0 sm:pl-0" role="group" aria-label="Bộ lọc" style={{ scrollbarWidth: 'none' }}>
                            <DateRangeFilter
                                startDate={startDate}
                                endDate={endDate}
                                onChange={(start, end) => {
                                    setStartDate(start);
                                    setEndDate(end);
                                }}
                            />
                            <SelectMenu
                                className="shrink-0"
                                value={statusFilter}
                                onChange={setStatusFilter}
                                options={TX_STATUS_OPTIONS.map((opt) => ({ ...opt, hint: statusCounts[opt.value] }))}
                                chip="Trạng thái"
                            />
                        </div>
                        <ChecklistMenu
                            icon={Highlighter}
                            label="Tô màu"
                            title="Tô màu dòng"
                            items={TX_HIGHLIGHTS}
                            checked={highlighted}
                            onChange={changeHighlighted}
                        />
                        <ChecklistMenu
                            icon={Columns3}
                            label="Cột"
                            title="Ẩn hiện cột"
                            items={TX_COLUMNS.map(({ id, header }) => ({ id, label: header }))}
                            checked={visibleColumns.map((col) => col.id)}
                            onChange={changeVisibleColumns}
                            /* Luôn giữ lại ít nhất một cột dữ liệu, ngoài cột thao tác */
                            minChecked={isVisible('actions') ? 2 : 1}
                            footer={hasCustomColumnWidths && (
                                <button
                                    type="button"
                                    onClick={resetAllColumnWidths}
                                    className="flex min-h-[var(--tap-min)] w-full items-center justify-center rounded-lg px-2 text-xs font-semibold text-blue-700 transition-colors hover:bg-blue-50"
                                >
                                    Đặt lại độ rộng cột
                                </button>
                            )}
                        />
                    </div>
                </div>
            </div>


            {isCarryOverOpen && <CarryOverModal onClose={() => setIsCarryOverOpen(false)} />}

            {/* Quick Create Customer Modal */}
            <AppModal
                isOpen={isQuickCreateOpen}
                onClose={() => setIsQuickCreateOpen(false)}
                closeOnBackdrop={false}
                title="Thêm khách hàng nhanh"
                size="sm"
                z={60}
                footer={(
                    <div className="modal-actions">
                        <Button action="cancel" onClick={() => setIsQuickCreateOpen(false)} />
                        <Button type="submit" form="quick-create-customer-form" action="save" loading={createCustomerMutation.isPending} />
                    </div>
                )}
            >
                <form id="quick-create-customer-form" onSubmit={handleQuickCreateSubmit} className="space-y-4">
                    <div>
                        <label htmlFor="quick-customer-name" className="mb-1 block text-sm font-semibold text-slate-700">Tên khách hàng</label>
                        <input
                            id="quick-customer-name"
                            ref={quickCreateNameRef}
                            required
                            className="input"
                            value={newCustomerName}
                            onChange={e => setNewCustomerName(e.target.value)}
                        />
                    </div>
                    <div>
                        <label htmlFor="quick-customer-contact" className="mb-1 block text-sm font-semibold text-slate-700">Thông tin liên hệ</label>
                        <input
                            id="quick-customer-contact"
                            className="input"
                            value={newCustomerContact}
                            onChange={e => setNewCustomerContact(e.target.value)}
                            placeholder="SĐT, Địa chỉ..."
                        />
                    </div>
                </form>
            </AppModal>

            <AppModal
                isOpen={isOpen}
                onClose={handleClose}
                closeOnBackdrop={false}
                title={editingId ? 'Sửa giao dịch' : 'Giao dịch mới'}
                size="4xl"
                className="max-lg:!max-w-md"
                bodyClassName="!p-0"
                footer={(
                    <div className="modal-actions">
                        {!editingId && (
                            <label className="mr-auto flex min-h-[var(--tap-min)] shrink-0 cursor-pointer select-none items-center gap-2 whitespace-nowrap text-sm font-medium text-slate-700">
                                <input
                                    type="checkbox"
                                    className="checkbox"
                                    checked={createAnother}
                                    onChange={(e) => setCreateAnother(e.target.checked)}
                                />
                                Tạo tiếp
                            </label>
                        )}
                        {editingId && isAdmin && (
                            <Button action="delete" compact onClick={() => setDeleteIds([editingId])} />
                        )}
                        <Button
                            action="cancel"
                            onClick={handleClose}
                            className={clsx('max-lg:!min-w-fit', !editingId && 'max-sm:hidden')}
                        />
                        <Button
                            type="submit"
                            form="tx-form"
                            action="save"
                            loading={createMutation.isPending || updateMutation.isPending}
                            className={clsx('max-lg:!min-w-fit', !editingId && 'max-lg:!flex-none')}
                        >
                            {createMutation.isPending || updateMutation.isPending ? 'Đang xử lý...' : 'Lưu giao dịch'}
                        </Button>
                    </div>
                )}
            >
                <form id="tx-form" onSubmit={handleSubmit}>
                    <TransactionFields
                        formData={formData}
                        setFormData={setFormData}
                        configs={configs}
                        showStatus={Boolean(editingId)}
                        customerField={(
                            <div className="grid grid-cols-[6rem_minmax(0,1fr)] items-center gap-3 border-b border-slate-100 px-5 transition-colors focus-within:bg-slate-50 focus-within:shadow-[inset_3px_0_0_var(--color-ink)]">
                                <label htmlFor="tx-customer" className="text-[13px] text-slate-600">Khách hàng</label>
                                <div className="relative" ref={comboboxRef}>
                                    <input
                                        id="tx-customer"
                                        required
                                        type="text"
                                        autoComplete="off"
                                        className="h-14 w-full bg-transparent text-right text-[15px] font-semibold text-slate-900 !outline-none placeholder:font-normal placeholder:text-slate-400"
                                        placeholder="Tìm hoặc tạo mới"
                                        value={customerSearch}
                                        onChange={(e) => {
                                            setCustomerSearch(e.target.value);
                                            setIsComboboxOpen(true);
                                            setHighlightedIndex(-1);
                                            // Clear ID if typing changes
                                            if (
                                                formData.customer_id &&
                                                e.target.value !== findCustomerById(customers, formData.customer_id)?.name
                                            ) {
                                                setFormData({ ...formData, customer_id: '' });
                                            }
                                        }}
                                        onFocus={() => setIsComboboxOpen(true)}
                                        onKeyDown={handleComboboxKeyDown}
                                    />
                                    {isComboboxOpen && (
                                        <div className="absolute z-[60] mt-2 w-full lg:bottom-full lg:mb-2 lg:mt-0 bg-white border border-slate-100 rounded-2xl shadow-2xl py-2 max-h-60 overflow-y-auto animate-in fade-in zoom-in-95 duration-200">
                                            {filteredCustomers?.map((customer, index) => (
                                                <div
                                                    key={getCustomerKey(customer) || `c-${index}`}
                                                    onClick={() => {
                                                        setFormData({ ...formData, customer_id: getCustomerKey(customer) });
                                                        setCustomerSearch(customer.name ?? '');
                                                        setIsComboboxOpen(false);
                                                        setHighlightedIndex(-1);
                                                    }}
                                                    className={clsx(
                                                        "px-5 py-3 cursor-pointer flex items-center gap-3 transition-colors",
                                                        highlightedIndex === index ? "bg-blue-50" : "hover:bg-slate-50"
                                                    )}
                                                >
                                                    <div className="w-8 h-8 rounded-full bg-blue-100 text-blue-600 flex items-center justify-center shrink-0">
                                                        <User size={16} />
                                                    </div>
                                                    <span className="text-sm font-medium text-slate-700">{customer.name}</span>
                                                </div>
                                            ))}
                                            {customerSearch &&
                                                !customers?.some((c) => isSameName(c.name, customerSearch)) && (
                                                <div
                                                    onClick={() => {
                                                        setNewCustomerName(customerSearch);
                                                        setIsQuickCreateOpen(true);
                                                        setIsComboboxOpen(false);
                                                    }}
                                                    className="px-5 py-4 border-t border-slate-50 hover:bg-blue-50 cursor-pointer text-blue-600 font-bold flex items-center gap-2 transition-colors"
                                                >
                                                    <UserPlus size={18} />
                                                    <span className="text-sm">Tạo mới "{customerSearch}"</span>
                                                </div>
                                            )}
                                            {customerSearch.length === 0 && filteredCustomers?.length === 0 && (
                                                <div className="px-4 py-3 text-slate-400 text-sm text-center">
                                                    Nhập tên để tìm kiếm...
                                                </div>
                                            )}
                                        </div>
                                    )}
                                </div>
                            </div>
                        )}
                        receiptField={(
                            <>
                            <div className="flex flex-wrap items-center gap-2 px-5 py-3">
                                <p className="mr-auto text-[13px] text-slate-600">Chứng từ</p>
                                {(editingId ? editingHasImage : Boolean(pendingUploadFile)) && (
                                    <button type="button" onClick={() => setIsImageDetailOpen(true)} disabled={txImageLoading} className="chip border-blue-200 bg-blue-50 text-blue-700">
                                        <Check size={16} /> Xem ảnh
                                    </button>
                                )}
                                <button type="button" onClick={pickFromCamera} disabled={txImageLoading} className="chip">
                                    <Camera size={16} /> Chụp
                                </button>
                                <button type="button" onClick={pickFromFile} disabled={txImageLoading} className="chip">
                                    <ImageIcon size={16} /> Thư viện
                                </button>
                            </div>
                            <input
                                type="file"
                                accept="image/*"
                                capture="environment"
                                disabled={!!editingId && uploadImageMutation.isPending}
                                ref={fileInputRef}
                                className="hidden"
                                onChange={(e) => {
                                    const file = e.target.files?.[0];
                                    handleSelectedImageFile(file);
                                    e.target.value = '';
                                }}
                            />
                            <input
                                type="file"
                                accept="image/*"
                                disabled={!!editingId && uploadImageMutation.isPending}
                                ref={fileUploadInputRef}
                                className="hidden"
                                onChange={(e) => {
                                    const file = e.target.files?.[0];
                                    handleSelectedImageFile(file);
                                    e.target.value = '';
                                }}
                            />
                            </>
                        )}
                    />
                </form>
            </AppModal>

            <DeleteConfirmationModal
                isOpen={deleteIds.length > 0}
                onClose={() => setDeleteIds([])}
                onConfirm={(pin) => deleteMutation.mutate({ ids: deleteIds, pin })}
                title={`Xóa ${deleteIds.length} giao dịch`}
                items={sortedTransactions.filter((t) => deleteIds.includes(t._id)).map((t) => ({
                    id: t._id,
                    title: resolveCustomerName(customers, t),
                    note: formatDate(t.transaction_date),
                    value: `${txBalance(asSettled(t)).total.toLocaleString('vi-VN')} ₫`,
                }))}
                isDeleting={deleteMutation.isPending}
            />


            {checkedTxs.length > 0 && !isOpen && (
                <div className="fixed bottom-6 left-1/2 z-30 hidden -translate-x-1/2 items-center gap-3 rounded-full border border-slate-200 bg-white py-2 pl-5 pr-2 text-sm shadow-xl xl:flex" role="status">
                    <span className="tabular-nums">
                        Đã chọn <strong>{checkedTxs.length}</strong> giao dịch · {checkedTxs.reduce((sum, t) => sum + txBalance(asSettled(t)).total, 0).toLocaleString('vi-VN')} ₫
                    </span>
                    <Button onClick={() => setCheckedIds([])}>Bỏ chọn</Button>
                    <Button action="delete" look="danger" onClick={() => setDeleteIds(checkedTxs.map((t) => t._id))} />
                </div>
            )}

            <div ref={listRef} className="card scroll-mt-4 overflow-hidden">
                {transactionsError && !rawTransactions ? (
                    <div className="p-4 sm:p-6">
                        <ErrorStates.Network
                            error={transactionsError}
                            onRetry={refetchTransactions}
                            showDetails={true}
                        />
                    </div>
                ) : isLoadingTransactions ? (
                    <SkeletonTable rows={8} columns={10} />
                ) : isOpen ? (
                    /* Khi mở form tạo/sửa: không mount danh sách (mobile + desktop) để mỗi keystroke không reconcile 2×N dòng */
                    <div
                        className="min-h-[min(45vh,360px)] bg-slate-50/20"
                        aria-hidden="true"
                    />
                ) : (
                    <>
                        {/* Điện thoại: thẻ 1 cột, tablet dọc (md): 2 cột; nhóm theo tháng. Bảng chỉ từ xl */}
                        <div className="space-y-2.5 bg-slate-50 p-3 md:grid md:grid-cols-2 md:gap-3 md:space-y-0 xl:hidden">
                            {monthGroups.map((group) => (
                                <React.Fragment key={group.key}>
                                    <p className="pt-1 text-[13px] font-semibold text-slate-600 md:col-span-2">
                                        Tháng {group.key} · <span className="font-mono normal-case">{group.total.toLocaleString('vi-VN')} ₫</span>
                                    </p>
                                    {group.items.map((tx) => {
                                        const customerName = resolveCustomerName(customers, tx);
                                        const shown = asSettled(tx);
                                        const { principal, interest, total, prepaid, settled } = txBalance(shown);
                                        const isPaid = tx.status === 'PAID';
                                        const amounts = [
                                            { id: 'principal', label: 'Gốc', value: principal.toLocaleString('vi-VN') },
                                            { id: 'rate', label: 'Lãi suất', value: `${Number(tx.interest_rate_snapshot || 0).toLocaleString('vi-VN')}%` },
                                            { id: 'months', label: 'Số tháng', value: interestMonths(shown).toLocaleString('vi-VN') },
                                            { id: 'interest', label: 'Lãi', value: interest.toLocaleString('vi-VN'), valueClass: !isPaid && 'text-amber-800' },
                                            { id: 'total', label: 'Tổng', value: total.toLocaleString('vi-VN'), valueClass: !isPaid && 'text-blue-700' },
                                        ].filter(({ id }) => isVisible(id));

                                        return (
                                            <div
                                                key={tx._id}
                                                data-tour="tx-row"
                                                role="button"
                                                tabIndex={0}
                                                onClick={() => setSelectedTxId(tx._id)}
                                                onKeyDown={(e) => {
                                                    if (e.key === 'Enter' || e.key === ' ') {
                                                        e.preventDefault();
                                                        setSelectedTxId(tx._id);
                                                    }
                                                }}
                                                className={clsx('cursor-pointer space-y-2.5 rounded-2xl border border-slate-200 p-3.5 transition-colors active:bg-slate-50', highlightClass(tx) || 'bg-white')}
                                            >
                                                {['customer', 'date', 'status'].some(isVisible) && (
                                                    <div className="flex items-start gap-3">
                                                        {isVisible('customer') && <Avatar name={customerName} />}
                                                        <div className="min-w-0 flex-1">
                                                            {isVisible('customer') && <p className="truncate font-semibold text-slate-900">{customerName}</p>}
                                                            {isVisible('date') && (
                                                                <p className="text-xs text-slate-500">
                                                                    {formatDate(tx.transaction_date)}{tx.carried_from && ` · Từ năm ${tx.carried_from.split('/')[0]}`}
                                                                </p>
                                                            )}
                                                        </div>
                                                        {isVisible('status') && <TxStatusBadge paid={isPaid} />}
                                                    </div>
                                                )}
                                                {isVisible('content') && tx.content?.trim() && (
                                                    <p className="line-clamp-3 whitespace-pre-line break-words text-sm text-slate-800">{tx.content.trim()}</p>
                                                )}
                                                {amounts.length > 0 && (
                                                    <div className="transaction-amounts grid gap-2 border-t border-dashed border-slate-200 pt-2.5 text-xs">
                                                        {amounts.map(({ id, label, value, valueClass }) => (
                                                            <div key={id}>
                                                                <p className="text-slate-500">{label}</p>
                                                                <p className={clsx('font-mono text-sm font-bold tabular-nums', valueClass)}>{value}</p>
                                                            </div>
                                                        ))}
                                                        {isVisible('total') && prepaid.total > 0 && (!isPaid || settled) && <p className="text-right font-medium tabular-nums text-emerald-700">Đã trả trước {prepaid.total.toLocaleString('vi-VN')}</p>}
                                                    </div>
                                                )}
                                            </div>
                                        );
                                    })}
                                </React.Fragment>
                            ))}

                            {totalFilteredCount === 0 && (
                                <div className="py-12 px-4 text-center md:col-span-2">
                                    <div className="flex flex-col items-center justify-center text-slate-400">
                                        <div className="w-12 h-12 bg-white rounded-full flex items-center justify-center mb-3 border border-dashed border-slate-200">
                                            <Search size={22} className="opacity-40" />
                                        </div>
                                        <p className="text-sm font-medium text-slate-500">Chưa có giao dịch nào</p>
                                        <p className="text-xs mt-1 text-slate-400">Thử đổi bộ lọc hoặc tạo giao dịch mới</p>
                                    </div>
                                </div>
                            )}
                        </div>

                        {/* xl+: bảng full chiều ngang, chi tiết mở trong hộp thoại */}
                        <div className="hidden overflow-x-auto xl:block">
                            <table className="table w-full whitespace-nowrap text-sm">
                                <caption className="sr-only">Danh sách giao dịch</caption>
                                <thead className="table-head sticky top-0 z-10 shadow-sm">
                                    <tr>
                                        {isAdmin && (
                                            <th scope="col" className="table-th w-px !pr-0">
                                                <input
                                                    type="checkbox"
                                                    className="checkbox align-middle"
                                                    aria-label="Chọn tất cả giao dịch trong trang"
                                                    disabled={paginatedTransactions.length === 0}
                                                    checked={checkedOnPage > 0 && checkedOnPage === paginatedTransactions.length}
                                                    ref={(el) => { if (el) el.indeterminate = checkedOnPage > 0 && checkedOnPage < paginatedTransactions.length; }}
                                                    onChange={(e) => toggleChecked(paginatedTransactions.map((t) => t._id), e.target.checked)}
                                                />
                                            </th>
                                        )}
                                        {visibleColumns.map(({ id, header, align }) => (
                                            <th key={id} scope="col" className={clsx('table-th relative', align)} style={widthStyle(id) || undefined}>
                                                {header}
                                                {id !== 'actions' && (
                                                    <ColumnResizer
                                                        label={header}
                                                        minWidth={minWidthOf(id)}
                                                        width={columnWidths[id]}
                                                        onResize={(w, save) => changeColumnWidth(id, w, save)}
                                                        onReset={() => changeColumnWidth(id, null, true)}
                                                    />
                                                )}
                                            </th>
                                        ))}
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                    {paginatedTransactions.map((tx) => {
                                        const customerName = resolveCustomerName(customers, tx);
                                        const row = { tx: asSettled(tx), customerName, balance: txBalance(asSettled(tx)), open: () => setSelectedTxId(tx._id), edit: () => handleEdit(tx), remove: isAdmin && (() => setDeleteIds([tx._id])) };
                                        const isChecked = checkedIds.includes(tx._id);
                                        const isSelected = isChecked || selectedTx?._id === tx._id;

                                        return (
                                            <tr
                                                key={tx._id}
                                                className={clsx(
                                                    'table-row cursor-pointer border-l-4 transition-colors',
                                                    isSelected ? 'border-l-blue-600' : 'border-l-transparent',
                                                    highlightClass(tx) || (isSelected ? '!bg-blue-50/70' : 'hover:bg-slate-50/90')
                                                )}
                                                onClick={() => setSelectedTxId(tx._id)}
                                                onDoubleClick={() => handleEdit(tx)}
                                                aria-selected={isSelected}
                                                data-tour="tx-row"
                                            >
                                                {isAdmin && (
                                                    <td className="table-td !p-0" data-tour="tx-select" onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
                                                        <label className="flex min-h-11 cursor-pointer items-center pl-4">
                                                            <input
                                                                type="checkbox"
                                                                className="checkbox"
                                                                aria-label={`Chọn giao dịch của ${customerName} ngày ${formatDate(tx.transaction_date)}`}
                                                                checked={isChecked}
                                                                onChange={(e) => toggleChecked([tx._id], e.target.checked)}
                                                            />
                                                        </label>
                                                    </td>
                                                )}
                                                {visibleColumns.map(({ id, align, cellClass, cell }) => (
                                                    <td
                                                        key={id}
                                                        className={clsx(
                                                            'table-td',
                                                            align,
                                                            cellClass,
                                                            columnWidths[id] && !TX_MONEY_COLUMNS.has(id) && 'overflow-hidden text-ellipsis'
                                                        )}
                                                        style={widthStyle(id) || undefined}
                                                    >
                                                        {cell(row)}
                                                    </td>
                                                ))}
                                            </tr>
                                        );
                                    })}
                                    {totalFilteredCount === 0 && (
                                        <tr>
                                            <td colSpan={visibleColumns.length + (isAdmin ? 1 : 0)} className="table-td py-12 text-center">
                                                <div className="flex flex-col items-center justify-center text-slate-400">
                                                    <div className="w-12 h-12 bg-slate-50 rounded-full flex items-center justify-center mb-3 border border-dashed border-slate-200">
                                                        <Search size={22} className="opacity-40" />
                                                    </div>
                                                    <p className="text-sm font-medium text-slate-500">Chưa có giao dịch nào</p>
                                                    <p className="text-xs mt-1">Thử thay đổi bộ lọc hoặc tạo giao dịch mới</p>
                                                </div>
                                            </td>
                                        </tr>
                                    )}
                                </tbody>
                            </table>
                        </div>

                        {totalFilteredCount > 0 && (
                            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-t border-slate-100 bg-slate-50/60 px-3 py-2 sm:gap-3 sm:px-4">
                                <p className="text-xs text-slate-600 tabular-nums sm:text-sm">
                                    <span className="font-medium text-slate-800">
                                        {txRangeFrom}–{txRangeTo}
                                    </span>
                                    <span className="text-slate-400"> / </span>
                                    {totalFilteredCount.toLocaleString('vi-VN')} giao dịch
                                </p>
                                <div className="flex flex-wrap items-center gap-2 sm:gap-3">
                                    <label className="flex items-center gap-2 text-xs font-medium text-slate-600">
                                        <span className="hidden whitespace-nowrap sm:inline">Số dòng/trang</span>
                                        <span className="whitespace-nowrap sm:hidden">Dòng</span>
                                        {customPageSize ? (
                                            <span className="inline-flex items-center gap-1">
                                                <input
                                                    type="number"
                                                    inputMode="numeric"
                                                    enterKeyHint="done"
                                                    min={1}
                                                    max={TX_PAGE_SIZE_MAX}
                                                    autoFocus
                                                    defaultValue={txPageSize}
                                                    className="input w-[5.5rem] py-1 text-xs sm:text-sm"
                                                    aria-label={`Nhập số giao dịch mỗi trang, tối đa ${TX_PAGE_SIZE_MAX}`}
                                                    onBlur={(e) => commitCustomPageSize(e.target.value)}
                                                    onKeyDown={(e) => {
                                                        if (e.key === 'Escape') e.currentTarget.value = txPageSize;
                                                        if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur();
                                                    }}
                                                />
                                                <button
                                                    type="button"
                                                    className="icon-btn border border-slate-200 bg-white text-emerald-700"
                                                    aria-label="Áp dụng số dòng mỗi trang"
                                                    onMouseDown={(e) => e.preventDefault()}
                                                    onClick={(e) => {
                                                        const input = e.currentTarget.previousElementSibling;
                                                        commitCustomPageSize(input?.value);
                                                    }}
                                                >
                                                    <Check size={16} aria-hidden />
                                                </button>
                                            </span>
                                        ) : (
                                            <select
                                                className="select max-w-[6.5rem] py-1 text-xs sm:text-sm"
                                                value={txPageSize}
                                                onChange={(e) => (e.target.value === 'custom'
                                                    ? setCustomPageSize(true)
                                                    : setTxPageSizeAndPersist(Number(e.target.value)))}
                                                aria-label="Số giao dịch mỗi trang"
                                            >
                                                {[...new Set([...TX_PAGE_SIZE_OPTIONS, txPageSize])].sort((a, b) => a - b).map((n) => (
                                                    <option key={n} value={n}>
                                                        {n}
                                                    </option>
                                                ))}
                                                <option value="custom">Nhập số…</option>
                                            </select>
                                        )}
                                    </label>
                                    <div className="flex items-center gap-1">
                                        <button
                                            type="button"
                                            className="icon-btn border border-slate-200 bg-white"
                                            disabled={txPage <= 1}
                                            onClick={() => goToPage(txPage - 1)}
                                            aria-label="Trang trước"
                                        >
                                            <ChevronLeft size={18} className="shrink-0" />
                                        </button>
                                        <span className="min-w-[3rem] text-center text-xs font-semibold tabular-nums text-slate-700 sm:min-w-[4.5rem] sm:text-sm">
                                            {txPage}/{totalTxPages}
                                        </span>
                                        <button
                                            type="button"
                                            className="icon-btn border border-slate-200 bg-white"
                                            disabled={txPage >= totalTxPages}
                                            onClick={() => goToPage(txPage + 1)}
                                            aria-label="Trang sau"
                                        >
                                            <ChevronRight size={18} className="shrink-0" />
                                        </button>
                                    </div>
                                </div>
                            </div>
                        )}
                    </>
                )}
            </div>
            {selectedTx && (() => {
                const shownTx = asSettled(selectedTx);
                const balance = txBalance(shownTx);
                const { principal, interest, total, prepaid } = balance;
                const period = interestPeriod(balance);
                const months = interestMonths(shownTx).toLocaleString('vi-VN');
                const rate = Number(selectedTx.interest_rate_snapshot || 0).toLocaleString('vi-VN');
                const typeConfig = configs?.find(c => c.code === selectedTx.type);
                const isPaid = selectedTx.status === 'PAID';
                const gross = isPaid && !balance.settled;
                const customerId = selectedTx.customer_id ?? selectedTx.customer?.id ?? selectedTx.customer;
                const customer = findCustomerById(customers, customerId);
                const customerName = customer?.name ?? 'Không xác định';
                const debt = customer?.total_debt == null ? null : Number(customer.total_debt);
                const CustomerRow = customerId ? Link : 'div';
                const closeDetail = () => setSelectedTxId(null);
                return (
                    <AppModal
                        isOpen
                        onClose={closeDetail}
                        title="Chi tiết giao dịch"
                        size="md"
                        bodyClassName="!p-0"
                        footer={
                            <div className="modal-actions">
                                <Button action="edit" onClick={() => { closeDetail(); handleEdit(selectedTx); }} />
                            </div>
                        }
                    >
                        <div className={clsx('px-5 py-6 text-center', isPaid ? 'bg-emerald-50 text-emerald-800' : 'bg-slate-50 text-ink')}>
                            <p className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1 text-[13px] font-semibold">
                                {isPaid ? <Check size={14} aria-hidden /> : <Clock size={14} aria-hidden />}
                                {isPaid ? 'Đã trả' : 'Chưa trả'}{isPaid && selectedTx.closed_at && ` ${formatDate(selectedTx.closed_at)}`}
                            </p>
                            <p className="mt-3 text-2xl font-bold tabular-nums [overflow-wrap:anywhere] sm:text-4xl">{total.toLocaleString('vi-VN')} ₫</p>
                            <p className="mt-1.5 text-sm text-slate-500">{typeConfig ? typeConfig.name : selectedTx.type} · {formatDate(selectedTx.transaction_date)}</p>
                            {selectedTx.carried_from && <p className="mt-1 text-sm text-slate-500">Đồng bộ từ khoản {selectedTx.carried_from.split('/')[1]} năm {selectedTx.carried_from.split('/')[0]}</p>}
                        </div>

                        <dl className="space-y-2 border-b border-dashed border-slate-300 px-5 py-4 text-sm tabular-nums">
                            <div className="flex justify-between gap-3"><dt className="text-slate-500">{prepaid.total > 0 && !gross ? 'Gốc còn' : 'Gốc'}</dt><dd className="font-semibold text-slate-900">{principal.toLocaleString('vi-VN')}</dd></div>
                            <div className="flex justify-between gap-3"><dt className="text-slate-500">Lãi{!(prepaid.total > 0 && gross) && <strong className="font-bold text-slate-900"> {rate}% × {months} tháng</strong>}</dt><dd className="font-bold text-slate-900">{interest > 0 && '+ '}{interest.toLocaleString('vi-VN')}</dd></div>
                            {prepaid.total > 0 && (
                                <div className="flex justify-between gap-3 text-emerald-700"><dt>{gross ? 'Trong đó trả trước' : `Đã trả trước (gốc ban đầu ${Number(selectedTx.amount).toLocaleString('vi-VN')}${period ? `; ${period}` : ''})`}</dt><dd className="font-semibold">{prepaid.total.toLocaleString('vi-VN')}</dd></div>
                            )}
                        </dl>

                        {selectedTx.content?.trim() && (
                            <div className="border-b border-slate-100 px-5 py-4">
                                <p className="text-[13px] text-slate-500">Nội dung</p>
                                <p className="mt-1 max-h-40 overflow-y-auto whitespace-pre-wrap break-words text-sm font-medium leading-relaxed text-slate-900">{selectedTx.content.trim()}</p>
                            </div>
                        )}

                        <CustomerRow
                            {...(customerId && { to: `/customers/${customerId}/debt` })}
                            className={clsx('flex items-center gap-3 px-5 py-4', customerId && 'transition-colors hover:bg-slate-50 focus-visible:bg-slate-50')}
                        >
                            <Avatar name={customerName} className="h-11 w-11 rounded-full text-sm" />
                            <span className="min-w-0 flex-1">
                                <span className="block break-words font-semibold text-slate-900">{customerName}</span>
                                {customer?.contact_info && <span className="block break-words text-[13px] text-slate-500">{customer.contact_info}</span>}
                                {debt != null && (
                                    <span className="block text-[13px] tabular-nums text-slate-500">
                                        {debt > 0 ? `Còn nợ ${debt.toLocaleString('vi-VN')} ₫` : 'Không còn nợ'}
                                    </span>
                                )}
                            </span>
                            {customerId && (
                                <span className="flex shrink-0 items-center gap-0.5 text-[13px] font-semibold text-blue-700">Xem công nợ <ChevronRight size={16} aria-hidden /></span>
                            )}
                        </CustomerRow>
                    </AppModal>
                );
            })()}
            <AppModal
                isOpen={isImagePickerOpen}
                onClose={() => setIsImagePickerOpen(false)}
                title="Thêm ảnh giao dịch"
                size="md"
                z={70}
                footer={(
                    <Button onClick={() => setIsImagePickerOpen(false)} className="w-full">Đóng</Button>
                )}
            >
                <p className="mb-4 text-sm font-medium text-slate-500">Chọn phương thức để đính kèm hình ảnh</p>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4">
                    <button
                        type="button"
                        onClick={() => {
                            setIsImagePickerOpen(false);
                            pickFromCamera();
                        }}
                        className="group flex flex-col items-center justify-center rounded-xl border-2 border-transparent bg-slate-50 p-6 transition-all hover:border-emerald-200 hover:bg-emerald-50 active:scale-95"
                    >
                        <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl border border-slate-100 bg-white text-slate-400 shadow-sm transition-all duration-300 group-hover:text-emerald-500 group-hover:shadow-emerald-100">
                            <Camera size={32} />
                        </div>
                        <span className="text-sm font-bold text-slate-700 group-hover:text-emerald-700">Chụp ảnh</span>
                        <span className="mt-1 text-[13px] font-bold text-slate-400">Camera</span>
                    </button>

                    <button
                        type="button"
                        onClick={() => {
                            setIsImagePickerOpen(false);
                            pickFromFile();
                        }}
                        className="group flex flex-col items-center justify-center rounded-xl border-2 border-transparent bg-slate-50 p-6 transition-all hover:border-blue-200 hover:bg-blue-50 active:scale-95"
                    >
                        <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl border border-slate-100 bg-white text-slate-400 shadow-sm transition-all duration-300 group-hover:text-blue-500 group-hover:shadow-blue-100">
                            <ImageIcon size={32} />
                        </div>
                        <span className="text-sm font-bold text-slate-700 group-hover:text-blue-700">Tải lên</span>
                        <span className="mt-1 text-[13px] font-bold text-slate-400">Thư viện</span>
                    </button>
                </div>
            </AppModal>

            {isImageDetailOpen && (
                <ImageDetailModal
                    isOpen={isImageDetailOpen}
                    imageUrl={txImageUrl}
                    onClose={() => setIsImageDetailOpen(false)}
                    onUpdate={() => {
                        setIsImageDetailOpen(false);
                        setIsImagePickerOpen(true);
                    }}
                    onDelete={() => {
                        setIsImageDetailOpen(false);
                        setIsDeleteImageModalOpen(true);
                    }}
                    isDeleting={deleteImageMutation.isPending}
                    isLoadingImage={txImageLoading}
                    error={txImageError}
                    hasImage={editingId ? editingHasImage : Boolean(pendingUploadFile)}
                />
            )}


            <DeleteConfirmationModal
                isOpen={isDeleteImageModalOpen}
                onClose={() => setIsDeleteImageModalOpen(false)}
                onConfirm={() => deleteImageMutation.mutate()}
                title="Xóa ảnh giao dịch"
            />
        </div>
    );
}

function ImageDetailModal({ isOpen, imageUrl, onClose, onDelete, onUpdate, isDeleting, isLoadingImage, error, hasImage }) {
    const [zoom, setZoom] = useState(1);
    const [rotation, setRotation] = useState(0);
    const [pan, setPan] = useState({ x: 0, y: 0 });
    const [isDragging, setIsDragging] = useState(false);
    const [startPan, setStartPan] = useState({ x: 0, y: 0 });
    const viewerRef = useRef(null);

    useScrollLock(isOpen);

    const showLoading = isLoadingImage;
    const showError = !!error;
    const canShowImage = !!imageUrl && !showLoading && !showError;

    const applyZoom = useCallback((computeNext) => {
        setZoom((prev) => {
            const next = Math.min(5, Math.max(0.5, computeNext(prev)));
            if (next <= 1) setPan({ x: 0, y: 0 });
            return next;
        });
    }, []);

    // Đưa focus vào trình xem khi mở, trả về chỗ cũ khi đóng
    useEffect(() => {
        if (!isOpen) return undefined;
        const opener = document.activeElement;
        viewerRef.current?.querySelector('button')?.focus();
        return () => opener?.focus?.();
    }, [isOpen]);

    const requestClose = useEffectEvent(() => onClose());

    // Keyboard shortcuts + overlay stack integration
    useEffect(() => {
        if (!isOpen) return undefined;

        const overlay = registerOverlay();

        const handleKeyDown = (e) => {
            if (!overlay.isTop()) return;

            if (e.key === 'Tab' && viewerRef.current) {
                trapFocus(viewerRef.current, e);
                return;
            }

            // Zoom with + / -
            if (e.key === '=' || e.key === '+') {
                e.preventDefault();
                applyZoom((z) => z + 0.5);
            }
            if (e.key === '-' || e.key === '_') {
                e.preventDefault();
                applyZoom((z) => z - 0.5);
            }
            // Reset with 0
            if (e.key === '0') {
                e.preventDefault();
                setZoom(1);
                setPan({ x: 0, y: 0 });
                setRotation(0);
            }
            // Pan with arrows
            const STEP = 50;
            if (e.key === 'ArrowUp') setPan(p => ({ ...p, y: p.y + STEP }));
            if (e.key === 'ArrowDown') setPan(p => ({ ...p, y: p.y - STEP }));
            if (e.key === 'ArrowLeft') setPan(p => ({ ...p, x: p.x + STEP }));
            if (e.key === 'ArrowRight') setPan(p => ({ ...p, x: p.x - STEP }));

            // Close with Esc
            if (e.key === 'Escape') {
                e.preventDefault();
                requestClose();
            }
        };

        document.addEventListener('keydown', handleKeyDown);
        return () => {
            document.removeEventListener('keydown', handleKeyDown);
            overlay.release();
        };
    }, [isOpen, applyZoom]);

    const handleWheel = (e) => {
        e.preventDefault();
        const delta = e.deltaY * -0.01;
        applyZoom((z) => z + delta);
    };

    // Pan Handlers
    const handleMouseDown = (e) => {
        if (zoom > 1) {
            setIsDragging(true);
            setStartPan({ x: e.clientX - pan.x, y: e.clientY - pan.y });
        }
    };

    const handleMouseMove = (e) => {
        if (isDragging && zoom > 1) {
            e.preventDefault();
            setPan({
                x: e.clientX - startPan.x,
                y: e.clientY - startPan.y
            });
        }
    };

    const handleMouseUp = () => {
        setIsDragging(false);
    };

    if (!isOpen) return null;

    return (
        <div
            ref={viewerRef}
            className="fixed inset-0 bg-black/95 z-[70] flex flex-col animate-in fade-in duration-200"
            role="dialog" aria-modal="true" aria-label="Chi tiết ảnh"
            onMouseUp={handleMouseUp}
            onMouseLeave={handleMouseUp}
        >
            {/* Toolbar */}
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 p-4 text-white/90 z-10 bg-gradient-to-b from-black/50 to-transparent"
                style={{ paddingTop: 'max(1rem, var(--safe-t))' }}>
                <div className="flex items-center gap-4 pointer-events-auto">
                    <button type="button" onClick={onClose} className="icon-btn text-white hover:bg-white/10" aria-label="Đóng">
                        <X size={24} />
                    </button>
                    <span className="font-medium text-base">Chi tiết ảnh</span>
                </div>

                {/* Center Controls */}
                <div className="flex items-center gap-3 bg-black/40 backdrop-blur-md px-4 py-2.5 rounded-full border border-white/10 pointer-events-auto shadow-xl">
                    <button type="button" onClick={() => applyZoom((z) => z - 0.5)} className="icon-btn text-white hover:bg-white/10" title="Thu nhỏ (-)" aria-label="Thu nhỏ">
                        <ZoomOut size={20} />
                    </button>
                    <span className="text-sm font-mono w-12 text-center select-none">{Math.round(zoom * 100)}%</span>
                    <button type="button" onClick={() => applyZoom((z) => z + 0.5)} className="icon-btn text-white hover:bg-white/10" title="Phóng to (+)" aria-label="Phóng to">
                        <ZoomIn size={20} />
                    </button>
                    <div className="w-px h-6 bg-white/20 mx-2" />
                    <button type="button" onClick={() => setRotation(r => r + 90)} className="icon-btn text-white hover:bg-white/10" title="Xoay" aria-label="Xoay ảnh">
                        <RotateCw size={20} />
                    </button>
                </div>

                {/* Right Controls */}
                <div className="flex items-center gap-2 pointer-events-auto">
                    <button
                        type="button"
                        onClick={onUpdate}
                        className="chip border-transparent bg-white/10 text-white hover:border-transparent hover:bg-white/15"
                    >
                        {hasImage ? 'Đổi ảnh' : 'Thêm ảnh'}
                    </button>
                    <button
                        type="button"
                        onClick={onDelete}
                        disabled={!hasImage || isDeleting}
                        className={clsx(
                            "chip border-transparent hover:border-transparent",
                            !hasImage || isDeleting ? "bg-white/5 text-white/40" : "bg-red-500/20 hover:bg-red-500/30 text-red-200"
                        )}
                    >
                        {isDeleting ? 'Đang xóa...' : 'Xóa ảnh'}
                    </button>
                    {canShowImage && (
                        <a
                            href={imageUrl}
                            download="transaction-image"
                            onClick={(e) => {
                                if (!isNativeApp()) return;
                                e.preventDefault();
                                fetch(imageUrl)
                                    .then((r) => r.blob())
                                    .then((b) => saveFile(b, `chung-tu.${(b.type.split('/')[1] || 'jpg').replace('jpeg', 'jpg')}`))
                                    .catch((err) => console.error('Save image failed', err));
                            }}
                            className="icon-btn text-white hover:bg-white/10"
                            title="Tải xuống"
                        >
                            <Download size={20} />
                        </a>
                    )}
                </div>
            </div>

            {/* Content */}
            <div
                className="min-h-0 flex-1 flex items-center justify-center overflow-hidden"
                style={{ paddingBottom: 'var(--safe-b)' }}
                onWheel={handleWheel}
                onMouseDown={handleMouseDown}
                onMouseMove={handleMouseMove}
            >
                {showLoading && (
                    <div className="flex items-center gap-2 text-white/70 text-sm font-medium">
                        <Loader2 size={18} className="animate-spin" />
                        Đang tải ảnh...
                    </div>
                )}

                {showError && (
                    <div className="text-white/70 text-sm font-medium">{error}</div>
                )}

                {!showLoading && !showError && !canShowImage && !hasImage && (
                    <div className="text-white/70 text-sm font-medium">Giao dịch chưa có ảnh</div>
                )}

                {canShowImage && (
                    <img
                        src={imageUrl}
                        alt="Transaction"
                        draggable={false}
                        style={{
                            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom}) rotate(${rotation}deg)`,
                            transition: isDragging ? 'none' : 'transform 0.15s ease',
                            cursor: zoom > 1 ? (isDragging ? 'grabbing' : 'grab') : 'default'
                        }}
                        className="max-w-full max-h-[calc(100vh-80px)] select-none"
                    />
                )}
            </div>
        </div>
    );
}
