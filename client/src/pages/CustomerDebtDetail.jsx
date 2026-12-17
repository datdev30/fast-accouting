import React, { useState, useRef } from 'react';
import { flushSync } from 'react-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useParams, Link } from 'react-router-dom';
import { getTransactions, getCustomers, getInterestConfigs, getCustomer, downloadAllTransactionsPdf, downloadDebtReportPdf, getBankAccountConfig, getPayments, generateVietQRUrl } from '../services/api';
import api from '../services/api'; // Import default api instance
import { useReactToPrint } from 'react-to-print';
import PrintableReport from '../components/PrintableReport';
import PrintableAllTransactions from '../components/PrintableAllTransactions';
import PrintPreviewFrame from '../components/PrintPreviewFrame';
import DownloadMenu from '../components/DownloadMenu';
import AppModal from '../components/AppModal';
import { ArrowLeft, Printer, FileText, Loader2, QrCode, Phone, MessageCircle, CheckCheck, HandCoins } from 'lucide-react';
import Avatar from '../components/Avatar';
import DebtHistoryList from '../components/DebtHistoryList';
import { todayYmd } from '../utils/dateUtils';
import { readMoney } from '../utils/numberToWords';
import { isNativeApp, saveFile } from '../utils/saveFile';
import { nodeToImage } from '../utils/nodeToImage';
import { clsx } from 'clsx';
import DateInput from '../components/DateInput';
import DateRangeFilter from '../components/DateRangeFilter';
import SelectMenu from '../components/SelectMenu';
import { useToast } from '../context/ToastContext';
import { getApiErrorMessage } from '../utils/errorMessage';
import LoadingSkeleton from '../components/LoadingSkeleton';
import { EmptyStates } from '../components/EmptyState';
import { ErrorStates } from '../components/ErrorState';
import Button from '../components/Button';
import PartialPaymentModal from '../components/PartialPaymentModal';
import PaymentLog from '../components/PaymentLog';
import PinInput, { PIN_LENGTH } from '../components/PinInput';
import { txBalance } from '../utils/txBalance';

const TILE_CLASS = 'flex min-h-[calc(var(--tap-min)+16px)]! min-w-0 flex-col items-center justify-center gap-1 rounded-xl border border-slate-200 bg-white px-1 text-[length:calc(var(--btn-fs)-2px)] font-semibold whitespace-nowrap text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 lg:min-h-[var(--tap-min)]! lg:flex-row lg:gap-2 lg:px-3 lg:text-[length:var(--btn-fs)] [&>svg]:size-[var(--btn-glyph)]';

const CustomerDebtDetail = () => {
    const { id } = useParams();
    const queryClient = useQueryClient();
    const { showToast } = useToast();

    const [startDate, setStartDate] = useState('');
    const [endDate, setEndDate] = useState('');
    const [historyStatus, setHistoryStatus] = useState('ALL');
    const [showPreview, setShowPreview] = useState(false);
    const [showAllTransactionsPreview, setShowAllTransactionsPreview] = useState(false);

    const [partialPayOpen, setPartialPayOpen] = useState(false);

    // Bulk Pay State
    const [bulkPayOpen, setBulkPayOpen] = useState(false);
    const [bulkPin, setBulkPin] = useState('');
    const [bulkDate, setBulkDate] = useState(todayYmd);
    const [bulkError, setBulkError] = useState('');
    const [bulkPinError, setBulkPinError] = useState('');

    // Print Refs
    const printRef = useRef();
    const printAllTransactionsRef = useRef();
    const [downloadAllTransactionsPdfLoading, setDownloadAllTransactionsPdfLoading] = useState(false);
    const [downloadPdfLoading, setDownloadPdfLoading] = useState(false);
    const [imageLoading, setImageLoading] = useState(false);
    const [offscreenReport, setOffscreenReport] = useState(false);

    const [showQRModal, setShowQRModal] = useState(false);
    const [qrCodeUrl, setQrCodeUrl] = useState(null);
    const [isGeneratingQR, setIsGeneratingQR] = useState(false);

    const handlePrint = useReactToPrint({
        contentRef: printRef,
        documentTitle: `Bao_cao_cong_no_${id}`,
    });

    const handlePrintAllTransactions = useReactToPrint({
        contentRef: printAllTransactionsRef,
        documentTitle: `Tat_ca_giao_dich_${id}`,
    });

    /** Tên file tải về: mã khách hàng và ngày tải, ví dụ KH001_17122026.pdf. */
    const downloadName = (ext) => `${customer.id || id}_${todayYmd().split('-').reverse().join('')}.${ext}`;

    const handleDownloadAllTransactionsPdf = async () => {
        // Prevent multiple simultaneous downloads
        if (downloadAllTransactionsPdfLoading) return;
        
        setDownloadAllTransactionsPdfLoading(true);
        try {
            const { blob } = await downloadAllTransactionsPdf(id, startDate || undefined, endDate || undefined);
            
            // Validate blob
            if (!blob || !(blob instanceof Blob)) {
                throw new Error('Dữ liệu PDF không hợp lệ');
            }
            
            // Check if blob is empty
            if (blob.size === 0) {
                throw new Error('File PDF rỗng');
            }
            
            await saveFile(blob, downloadName('pdf'));
            
            showToast('Thành công', 'File PDF đã được tải xuống', 'success');
        } catch (e) {
            console.error('Download All Transactions PDF error:', e);
            showToast('Lỗi', getApiErrorMessage(e, 'Tải PDF tất cả giao dịch'), 'error');
        } finally {
            setDownloadAllTransactionsPdfLoading(false);
        }
    };

    // Fetch single customer details directly
    const { data: customerData, isLoading: isCustomerLoading, error: customerError, refetch: refetchCustomer } = useQuery({
        queryKey: ['customer', id],
        queryFn: () => getCustomer(id),
        enabled: !!id,
        retry: 1
    });

    // Fallback to list if single fetch fails or while loading (optional, but good for UX if list already loaded)
    const { data: customers, isLoading: isCustomersLoading } = useQuery({ queryKey: ['customers'], queryFn: getCustomers });
    const { data: configs } = useQuery({ queryKey: ['interest-configs'], queryFn: getInterestConfigs });

    // Prefer specific fetch, fallback to list (safeguard)
    const customer = customerData || customers?.find(c => c.id === id || c._id === id);

    const { data: transactions, isLoading, error: transactionsError, refetch: refetchTransactions } = useQuery({
        queryKey: ['transactions', id, startDate, endDate],
        queryFn: () => getTransactions(id, startDate || undefined, endDate || undefined),
        enabled: !!id,
        retry: 1
    });

    const bulkPayMutation = useMutation({
        mutationFn: async (data) => {
            const res = await api.post('/transactions/bulk-pay', data);
            return res.data;
        },
        onSuccess: (data) => {
            queryClient.invalidateQueries({ queryKey: ['transactions'] });
            queryClient.invalidateQueries({ queryKey: ['customers'] });
            queryClient.invalidateQueries({ queryKey: ['customer', id] });
            queryClient.invalidateQueries({ queryKey: ['debt-report'] });
            queryClient.invalidateQueries({ queryKey: ['overview-summary'] });
            closeBulkPay();
            showToast('Thành công', `Đã thanh toán ${data.count} giao dịch`, 'success');
        },
        onError: (err) => {
            const errorMsg = getApiErrorMessage(err, 'Thanh toán hàng loạt');
            if (errorMsg.toLowerCase().includes('pin') || errorMsg.toLowerCase().includes('mã')) {
                setBulkPin('');
                setBulkPinError(errorMsg);
            } else {
                setBulkError(errorMsg);
            }
        }
    });

    // Load bank account config for QR code
    const { data: payments } = useQuery({ queryKey: ['payments', id], queryFn: () => getPayments(id), retry: 1 });

    const { data: bankConfig, isLoading: isLoadingBankConfig } = useQuery({
        queryKey: ['bank-account-config'],
        queryFn: getBankAccountConfig,
        staleTime: 1000 * 60 * 5,
    });

    // Calculate total debt amount
    const totalDebtAmount = React.useMemo(() => {
        if (!transactions) return 0;
        return transactions
            .filter(tx => tx.status === 'OPEN')
            .reduce((sum, tx) => sum + txBalance(tx).total, 0);
    }, [transactions]);

    // Generate QR code for payment
    const handleGenerateQR = async () => {
        if (!bankConfig || !customer) {
            showToast('Thông báo', 'Đang tải cấu hình ngân hàng...', 'info');
            return;
        }

        if (!bankConfig.bank_code || !bankConfig.account_number || !bankConfig.account_holder) {
            showToast('Lỗi', 'Chưa cấu hình thông tin ngân hàng. Vui lòng cấu hình trong Settings.', 'error');
            return;
        }

        setIsGeneratingQR(true);
        try {
            const addInfo = `TT ${customer.name || id}`.substring(0, 23);
            const qrUrl = generateVietQRUrl(
                bankConfig.bank_code,
                bankConfig.account_number,
                bankConfig.account_holder,
                null,
                totalDebtAmount > 0 ? totalDebtAmount : null,
                addInfo
            );
            setQrCodeUrl(qrUrl);
            setShowQRModal(true);
        } catch (error) {
            console.error('Lỗi khi tạo QR code:', error);
            showToast('Lỗi', getApiErrorMessage(error, 'Tạo liên kết mã QR thanh toán'), 'error');
        } finally {
            setIsGeneratingQR(false);
        }
    };

    // Download PDF báo cáo công nợ
    const handleDownloadPdf = async () => {
        if (downloadPdfLoading) return;
        
        setDownloadPdfLoading(true);
        try {
            const { blob } = await downloadDebtReportPdf(id, startDate || undefined, endDate || undefined);
            
            if (!blob || !(blob instanceof Blob)) {
                throw new Error('Dữ liệu PDF không hợp lệ');
            }
            
            if (blob.size === 0) {
                throw new Error('File PDF rỗng');
            }
            
            await saveFile(blob, downloadName('pdf'));
            
            showToast('Thành công', 'File PDF đã được tải xuống', 'success');
        } catch (e) {
            console.error('Download PDF error:', e);
            showToast('Lỗi', getApiErrorMessage(e, 'Tải PDF báo cáo công nợ'), 'error');
        } finally {
            setDownloadPdfLoading(false);
        }
    };

    /** Lưu bản xem trước thành một ảnh liền. */
    const handleDownloadImage = async (ref, type) => {
        setImageLoading(true);
        try {
            await saveFile(await nodeToImage(ref.current, type), downloadName(type === 'jpeg' ? 'jpg' : type));
            showToast('Thành công', 'Ảnh đã được tải xuống', 'success');
        } catch (e) {
            console.error('Download image error:', e);
            showToast('Lỗi', 'Không tạo được ảnh. Thử lại hoặc tải PDF.', 'error');
        } finally {
            setImageLoading(false);
        }
    };

    /** Tải phiếu nợ từ ngoài trang; ảnh cần phiếu có trên trang nên dựng tạm ngoài màn hình. */
    const handleDownloadReport = async (type) => {
        if (type === 'pdf') return handleDownloadPdf();
        flushSync(() => setOffscreenReport(true));
        await handleDownloadImage(printRef, type);
        setOffscreenReport(false);
    };

    /** Đóng hộp tất toán và xóa PIN đã nhập. */
    const closeBulkPay = () => {
        setBulkPayOpen(false);
        setBulkPin('');
        setBulkError('');
        setBulkPinError('');
    };

    const handleBulkPay = (e) => {
        e.preventDefault();
        setBulkError('');
        setBulkPinError('');

        // Validate PIN
        const pin = bulkPin.trim();
        if (!pin) {
            setBulkPinError('Vui lòng nhập mã PIN');
            return;
        }
        if (pin.length !== 4 || !/^\d{4}$/.test(pin)) {
            setBulkPinError('PIN phải là 4 chữ số');
            return;
        }

        // Validate date
        if (!bulkDate) {
            setBulkError('Vui lòng chọn ngày thanh toán');
            return;
        }
        const payDate = new Date(bulkDate);
        if (isNaN(payDate.getTime())) {
            setBulkError('Ngày thanh toán không hợp lệ');
            return;
        }
        bulkPayMutation.mutate({
            customer_id: id,
            payment_date: bulkDate,
            pin: pin
        });
    };

    // Group by month (Ascending for Print - Oldest First)
    const groupedTransactions = React.useMemo(() => {
        if (!transactions || !Array.isArray(transactions)) return {};
        const sortedTxs = [...transactions].sort((a, b) => new Date(a.transaction_date) - new Date(b.transaction_date));
        const groups = {};
        sortedTxs.forEach(tx => {
            const date = new Date(tx.transaction_date);
            if (isNaN(date.getTime())) {
                if (!groups['Khác']) groups['Khác'] = [];
                groups['Khác'].push(tx);
                return;
            }
            const displayKey = `${(date.getMonth() + 1).toString().padStart(2, '0')}/${date.getFullYear()}`;
            if (!groups[displayKey]) groups[displayKey] = [];
            groups[displayKey].push(tx);
        });
        return groups;
    }, [transactions]);

    let remainingPrincipal = 0;
    let remainingInterest = 0;
    for (const tx of transactions ?? []) {
        if (tx.status !== 'OPEN') continue;
        const balance = txBalance(tx);
        remainingPrincipal += balance.principal;
        remainingInterest += balance.interest;
    }
    const totalRemaining = remainingPrincipal + remainingInterest;

    const txList = transactions ?? [];
    const historyCounts = {
        ALL: txList.length,
        OPEN: txList.filter((t) => t.status !== 'PAID').length,
        PAID: txList.filter((t) => t.status === 'PAID').length,
    };
    const shownHistory = txList.filter((t) => historyStatus === 'ALL' || (t.status === 'PAID') === (historyStatus === 'PAID'));

    if (!customer) {
        if (isCustomerLoading || isCustomersLoading) {
            return (
                <div className="space-y-4">
                    <LoadingSkeleton.Card count={2} />
                </div>
            );
        }
        return (
            <div className="space-y-4">
                <Link to="/customers" className="inline-flex min-h-[var(--tap-min)] items-center gap-1 text-sm font-semibold text-slate-500 hover:text-blue-600">
                    <ArrowLeft size={18} /> Khách hàng
                </Link>
                <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6">
                    {!customerError || customerError.response?.status === 404 ? (
                        <ErrorStates.NotFound description="Khách hàng này không tồn tại hoặc đã bị xóa." />
                    ) : (
                        <ErrorStates.Network error={customerError} onRetry={refetchCustomer} showDetails={true} />
                    )}
                </div>
            </div>
        );
    }

    // contact_info là chữ tự do ("SĐT, địa chỉ…") — lấy số điện thoại đầu tiên nếu có
    const phone = (customer.contact_info || '')
        .replace(/[\s.-]/g, '')
        .match(/(?:\+84|0)\d{9,10}/)?.[0]
        ?.replace(/^\+84/, '0');
    const hasOpenTx = transactions?.some((tx) => tx.status === 'OPEN');
    const isCleared = !isLoading && !transactionsError && !hasOpenTx;

    return (
        <div className="space-y-4 pb-20 lg:space-y-6 lg:pb-0">
            <Link to="/customers" className="inline-flex min-h-[var(--tap-min)] items-center gap-1 text-sm font-semibold text-slate-500 hover:text-blue-600">
                <ArrowLeft size={18} /> Khách hàng
            </Link>

            <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white" aria-label="Khách hàng và công nợ">
                <div className="flex flex-col gap-3 p-4 lg:flex-row lg:flex-wrap lg:items-center lg:px-5">
                    <div className="flex min-w-0 items-center gap-3 lg:min-w-64 lg:flex-1">
                        <Avatar name={customer.name} className="h-14 w-14 rounded-2xl font-heading text-base font-bold" />
                        <div className="min-w-0 flex-1 lg:flex-initial">
                            <h1 className="break-words font-heading text-lg font-bold leading-snug text-slate-900 lg:text-xl">{customer.name}</h1>
                            <p className="truncate text-sm text-slate-500">{customer.contact_info || 'Không có thông tin liên hệ'}</p>
                        </div>
                        <Button
                            action="edit"
                            iconOnly
                            to="/customers"
                            state={{ edit: { id: customer.id || customer._id, name: customer.name, contact_info: customer.contact_info } }}
                            aria-label="Sửa thông tin khách hàng"
                            className="shrink-0"
                        />
                    </div>
                    <div data-tour="debt-tiles" className={clsx('grid gap-2 lg:flex', phone ? 'grid-cols-3 sm:grid-cols-6' : 'grid-cols-4')}>
                        {[
                            ...(phone ? [
                                { label: 'Gọi', icon: Phone, tone: 'text-emerald-600', href: `tel:${phone}` },
                                { label: 'Zalo', icon: MessageCircle, tone: 'text-blue-600', href: `https://zalo.me/${phone}`, target: '_blank', rel: 'noreferrer' },
                            ] : []),
                            { label: 'Mã QR', icon: QrCode, tone: 'text-teal-600', onClick: handleGenerateQR, disabled: isGeneratingQR || totalDebtAmount === 0 || isLoadingBankConfig },
                            { label: 'Phiếu nợ', icon: Printer, tone: 'text-blue-600', onClick: () => setShowPreview(true) },
                            { label: 'Tải xuống', download: true },
                            { label: 'Tất cả GD', icon: FileText, tone: 'text-slate-600', onClick: () => setShowAllTransactionsPreview(true) },
                        ].map(({ label, icon: Icon, tone, download, ...props }) => {
                            if (download) {
                                return <DownloadMenu key={label} tileClassName={TILE_CLASS} loading={downloadPdfLoading || imageLoading} onSelect={handleDownloadReport} />;
                            }
                            const Tile = props.href ? 'a' : 'button';
                            return (
                                <Tile
                                    key={label}
                                    {...(!props.href && { type: 'button' })}
                                    {...props}
                                    className={TILE_CLASS}
                                >
                                    <Icon size={20} className={clsx(tone, Icon === Loader2 && 'animate-spin')} />
                                    {label}
                                </Tile>
                            );
                        })}
                    </div>
                </div>

                <div className={clsx('flex flex-col gap-4 border-t border-slate-100 px-4 py-4 lg:flex-row lg:items-center lg:gap-10 lg:px-5', isCleared ? 'bg-emerald-50 text-emerald-800' : 'text-ink')}>
                    <div className="min-w-0 lg:flex-1">
                        <p className="text-[13px] text-slate-500">
                            {isLoading ? 'Đang tải công nợ…' : transactionsError ? 'Chưa tải được công nợ' : startDate || endDate ? 'Còn phải thu trong khoảng ngày đang lọc' : 'Còn phải thu'}
                        </p>
                        <p className="text-2xl font-bold leading-tight tabular-nums [overflow-wrap:anywhere] sm:text-3xl">{isLoading || transactionsError ? '—' : `${totalRemaining.toLocaleString('vi-VN')} ₫`}</p>
                        {!isLoading && !transactionsError && totalRemaining > 0 && <p className="mt-1 text-[13px] text-slate-500">{readMoney(totalRemaining)}</p>}
                    </div>
                    {!isCleared && (
                        <dl className="grid grid-cols-2 gap-4 border-t border-slate-200 pt-3 tabular-nums lg:flex lg:gap-10 lg:border-0 lg:pt-0">
                            {[['Nợ gốc', remainingPrincipal], ['Tiền lãi', remainingInterest]].map(([label, value]) => (
                                <div key={label}>
                                    <dt className="text-[13px] text-slate-500">{label}</dt>
                                    <dd className="whitespace-nowrap text-base font-semibold">{isLoading || transactionsError ? '—' : `${value.toLocaleString('vi-VN')} ₫`}</dd>
                                </div>
                            ))}
                        </dl>
                    )}
                    {hasOpenTx && (
                        <div
                            data-tour="debt-pay"
                            className="fixed inset-x-3 z-30 mx-auto grid max-w-xl grid-cols-2 gap-2 rounded-full border border-slate-200 bg-white p-1.5 shadow-lift lg:static lg:mx-0 lg:flex lg:border-0 lg:bg-transparent lg:p-0 lg:shadow-none"
                            style={{ bottom: 'var(--tabbar-h)' }}
                        >
                            <Button
                                icon={HandCoins}
                                onClick={() => setPartialPayOpen(true)}
                            >
                                Trả một phần
                            </Button>
                            <Button
                                look="primary"
                                icon={CheckCheck}
                                onClick={() => setBulkPayOpen(true)}
                            >
                                Tất toán
                            </Button>
                        </div>
                    )}
                </div>
            </section>

            {partialPayOpen && <PartialPaymentModal customerId={id} onClose={() => setPartialPayOpen(false)} />}

            {/* Bulk Pay Modal */}
            <AppModal
                isOpen={bulkPayOpen}
                onClose={closeBulkPay}
                title="Tất toán công nợ"
                icon={(
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-emerald-700">
                        <CheckCheck size={20} aria-hidden />
                    </span>
                )}
                size="md"
                z={60}
                bodyClassName="!p-0"
                footer={(
                    <div className="grid w-full grid-cols-2 gap-2">
                        <Button action="cancel" onClick={closeBulkPay} />
                        <Button
                            type="submit"
                            form="bulk-pay-form"
                            look="primary"
                            icon={CheckCheck}
                            loading={bulkPayMutation.isPending}
                            disabled={bulkPin.length !== PIN_LENGTH || !bulkDate || bulkPayMutation.isPending}
                        >
                            {bulkPayMutation.isPending ? 'Đang xử lý…' : 'Tất toán'}
                        </Button>
                    </div>
                )}
            >
                <div className="border-b border-slate-100 bg-slate-50 px-5 py-5 text-center">
                    <div className="flex flex-wrap items-center justify-center gap-2">
                        <span className="max-w-full truncate text-sm font-semibold text-slate-800">{customer.name}</span>
                        <span className="rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-xs font-semibold tabular-nums text-slate-600">
                            {historyCounts.OPEN} khoản đang mở
                        </span>
                    </div>
                    <p className="mt-2.5 text-2xl font-bold leading-tight tabular-nums text-ink [overflow-wrap:anywhere] sm:text-3xl">
                        {totalRemaining.toLocaleString('vi-VN')} ₫
                    </p>
                    {totalRemaining > 0 && (
                        <p className="mt-1 text-[13px] text-slate-500">{readMoney(totalRemaining)}</p>
                    )}
                    <dl className="mt-4 grid grid-cols-2 gap-3 border-t border-slate-200/80 pt-3 text-left tabular-nums">
                        <div className="min-w-0">
                            <dt className="text-xs text-slate-500">Nợ gốc</dt>
                            <dd className="mt-0.5 text-sm font-semibold text-slate-900 [overflow-wrap:anywhere]">
                                {remainingPrincipal.toLocaleString('vi-VN')} ₫
                            </dd>
                        </div>
                        <div className="min-w-0 text-right">
                            <dt className="text-xs text-slate-500">Tiền lãi</dt>
                            <dd className="mt-0.5 text-sm font-semibold text-amber-800 [overflow-wrap:anywhere]">
                                {remainingInterest.toLocaleString('vi-VN')} ₫
                            </dd>
                        </div>
                    </dl>
                    {(startDate || endDate) && (
                        <p className="mt-3 rounded-xl border border-amber-200/80 bg-amber-50 px-3 py-2 text-left text-xs leading-relaxed text-amber-900">
                            Tất toán sẽ đóng toàn bộ khoản đang mở trong năm của khách hàng, không giới hạn theo bộ lọc ngày.
                        </p>
                    )}
                </div>

                <form id="bulk-pay-form" onSubmit={handleBulkPay}>
                    <div className="grid grid-cols-[7.5rem_minmax(0,1fr)] items-center gap-3 border-b border-slate-100 px-5 transition-colors focus-within:bg-slate-50 focus-within:shadow-[inset_3px_0_0_var(--color-ink)]">
                        <label htmlFor="bulk-pay-date" className="text-[13px] font-medium text-slate-600">Ngày tất toán</label>
                        <DateInput
                            id="bulk-pay-date"
                            required
                            className="h-14 w-full bg-transparent text-right text-[15px] font-semibold text-slate-900 !outline-none placeholder:font-normal placeholder:text-slate-400 tabular-nums"
                            value={bulkDate}
                            onChange={e => {
                                setBulkDate(e.target.value);
                                setBulkError('');
                            }}
                        />
                    </div>
                    {bulkDate && bulkDate !== todayYmd() && (
                        <p className="border-b border-slate-100 bg-slate-50/70 px-5 py-2 text-xs text-slate-500">
                            Tiền lãi sẽ được tính chốt theo ngày {bulkDate.split('-').reverse().join('/')}.
                        </p>
                    )}

                    <div className="space-y-3 px-5 py-5 text-center">
                        <label htmlFor="bulk-pay-pin" className="block text-sm font-semibold text-slate-800">
                            Nhập mã PIN để xác nhận
                        </label>
                        <PinInput
                            id="bulk-pay-pin"
                            value={bulkPin}
                            onChange={(val) => {
                                setBulkPin(val);
                                setBulkPinError('');
                            }}
                            invalid={Boolean(bulkPinError)}
                            describedBy={bulkPinError ? 'bulk-pin-error' : undefined}
                            autoFocus
                        />
                        {bulkPinError && (
                            <p id="bulk-pin-error" role="alert" className="text-xs font-medium text-red-600">
                                {bulkPinError}
                            </p>
                        )}
                    </div>

                    {bulkError && (
                        <div className="px-5 pb-4">
                            <div className="alert alert-error animate-in fade-in slide-in-from-top-1 justify-center text-center text-xs font-semibold" role="alert">
                                {bulkError}
                            </div>
                        </div>
                    )}
                </form>
            </AppModal>

            {/* Print Preview Modal */}
            {offscreenReport && (
                <div className="print-preview-frame" style={{ position: 'fixed', left: -9999, top: 0 }} inert>
                    <div className="print-preview-frame__scale" style={{ position: 'static', transform: 'none' }}>
                        <PrintableReport
                            ref={printRef}
                            customer={customer}
                            payments={payments}
                            groupedTransactions={groupedTransactions}
                            totalPrincipal={remainingPrincipal}
                            totalInterest={remainingInterest}
                        />
                    </div>
                </div>
            )}

            <AppModal
                isOpen={showPreview}
                onClose={() => setShowPreview(false)}
                title="Xem trước bản in"
                icon={<Printer size={20} className="shrink-0 text-blue-600" />}
                size="5xl"
                sheetOnMobile={false}
                className="h-[90dvh] print:hidden [&_.modal-header]:px-3 [&_.modal-header]:py-3 sm:[&_.modal-header]:px-4"
                bodyClassName="!p-0 flex flex-col overflow-hidden bg-slate-100"
                headerExtra={(
                    <>
                        <DownloadMenu
                            loading={downloadPdfLoading || imageLoading}
                            onSelect={(type) => (type === 'pdf' ? handleDownloadPdf() : handleDownloadImage(printRef, type))}
                        />
                        <Button look="primary" icon={Printer} compact aria-label="In ngay" onClick={() => (isNativeApp() ? handleDownloadPdf() : handlePrint())} disabled={downloadPdfLoading}>In ngay</Button>
                    </>
                )}
            >
                <PrintPreviewFrame>
                    <PrintableReport
                        ref={printRef}
                        customer={customer}
                        payments={payments}
                        groupedTransactions={groupedTransactions}
                        totalPrincipal={remainingPrincipal}
                        totalInterest={remainingInterest}
                    />
                </PrintPreviewFrame>
            </AppModal>

            {/* Print All Transactions Preview Modal */}
            <AppModal
                isOpen={showAllTransactionsPreview}
                onClose={() => setShowAllTransactionsPreview(false)}
                title="Xem trước tất cả giao dịch"
                icon={<FileText size={20} className="shrink-0 text-blue-600" />}
                size="5xl"
                sheetOnMobile={false}
                className="h-[90dvh] print:hidden [&_.modal-header]:px-3 [&_.modal-header]:py-3 sm:[&_.modal-header]:px-4"
                bodyClassName="!p-0 flex flex-col overflow-hidden bg-slate-100"
                headerExtra={(
                    <>
                        <DownloadMenu
                            loading={downloadAllTransactionsPdfLoading || imageLoading}
                            onSelect={(type) => (type === 'pdf' ? handleDownloadAllTransactionsPdf() : handleDownloadImage(printAllTransactionsRef, type))}
                        />
                        <Button look="primary" icon={Printer} compact aria-label="In ngay" onClick={() => (isNativeApp() ? handleDownloadAllTransactionsPdf() : handlePrintAllTransactions())} disabled={downloadAllTransactionsPdfLoading}>In ngay</Button>
                    </>
                )}
            >
                <PrintPreviewFrame>
                    <PrintableAllTransactions
                        ref={printAllTransactionsRef}
                        customer={customer}
                        payments={payments}
                        groupedTransactions={groupedTransactions}
                        transactions={transactions}
                    />
                </PrintPreviewFrame>
            </AppModal>

            <PaymentLog customerId={id} />

            <section className="rounded-2xl border border-slate-200 bg-white" aria-label="Lịch sử giao dịch">
                <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 p-4 lg:px-5">
                    <h2 className="w-full font-heading font-bold text-slate-900 sm:mr-auto sm:w-auto">Lịch sử giao dịch</h2>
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
                        chip="Trạng thái"
                        value={historyStatus}
                        onChange={setHistoryStatus}
                        options={[
                            { value: 'ALL', label: 'Tất cả', hint: historyCounts.ALL },
                            { value: 'OPEN', label: 'Chưa trả', hint: historyCounts.OPEN },
                            { value: 'PAID', label: 'Đã trả', hint: historyCounts.PAID },
                        ]}
                    />
                </div>

                {transactionsError ? (
                    <div className="p-4">
                        <ErrorStates.Network error={transactionsError} onRetry={refetchTransactions} showDetails={true} />
                    </div>
                ) : isLoading ? (
                    <div className="p-4"><LoadingSkeleton.Table rows={5} columns={4} /></div>
                ) : !transactions?.length ? (
                    (startDate || endDate) ? (
                        <EmptyStates.NoResults action={() => { setStartDate(''); setEndDate(''); }} actionLabel="Xóa bộ lọc" />
                    ) : (
                        <EmptyStates.NoTransactions />
                    )
                ) : shownHistory.length === 0 ? (
                    <p className="p-8 text-center text-sm text-slate-500">Không có giao dịch {historyStatus === 'PAID' ? 'đã trả' : 'chưa trả'}.</p>
                ) : (
                    <div className="rounded-b-2xl bg-slate-100"><DebtHistoryList transactions={shownHistory} configs={configs} /></div>
                )}
            </section>

            {/* QR Code Payment Modal */}
            <AppModal
                isOpen={showQRModal}
                onClose={() => {
                    setShowQRModal(false);
                    setQrCodeUrl(null);
                }}
                title="Mã QR thanh toán"
                icon={(
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-teal-100">
                        <QrCode size={20} className="text-teal-600" />
                    </div>
                )}
                size="md"
                z={70}
            >
                {qrCodeUrl ? (
                    <div className="flex flex-col items-center justify-center space-y-3">
                        <p className="text-xs text-slate-500">Quét mã để chuyển khoản</p>
                        <div className="rounded-lg border border-slate-200 bg-white p-3 shadow-md">
                            <img
                                src={qrCodeUrl}
                                alt="Mã QR thanh toán"
                                className="h-56 w-56 max-w-full object-contain sm:h-64 sm:w-64"
                            />
                        </div>
                        <div className="space-y-1.5 text-center">
                            <p className="text-sm font-semibold tabular-nums text-slate-700">Số tiền: {totalDebtAmount.toLocaleString('vi-VN')} ₫</p>
                            {bankConfig && (
                                <>
                                    <p className="font-mono text-xs text-slate-500">{bankConfig.account_number}</p>
                                    <p className="text-xs text-slate-600">{bankConfig.account_holder}</p>
                                </>
                            )}
                        </div>
                    </div>
                ) : (
                    <div className="flex flex-col items-center justify-center space-y-3 px-4 py-8">
                        <Loader2 size={36} className="animate-spin text-slate-400" />
                        <p className="text-sm text-slate-500">Đang tạo mã QR...</p>
                    </div>
                )}
            </AppModal>
        </div>
    );
};

export default CustomerDebtDetail;
