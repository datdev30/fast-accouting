import { useState } from 'react';
import { Navigate } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Check, DatabaseBackup, Download, FileJson, History } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { getApiErrorMessage } from '../utils/errorMessage';
import { exportBackupBundle, importBackupBundle } from '../services/api';
import { saveFile } from '../utils/saveFile';
import Button from '../components/Button';
import DeleteConfirmationModal from '../components/DeleteConfirmationModal';

const LABELS = {
    customers: 'Khách hàng',
    transactions: 'Giao dịch',
    payments: 'Lần trả tiền',
    interest_configs: 'Mức lãi suất',
    bank_account_config: 'Tài khoản ngân hàng',
    system_notifications: 'Thông báo hệ thống',
    app_settings: 'Năm làm việc',
    users: 'Người dùng',
    counters: 'Bộ đếm mã',
};

/** Đọc file người dùng chọn và đếm số bản ghi từng phần, báo lỗi nếu không phải bản sao lưu. */
async function readBackupFile(file) {
    let backup;
    try {
        backup = JSON.parse(await file.text());
    } catch {
        throw new Error('File không đọc được, có thể đã bị hỏng');
    }
    const counts = Object.keys(LABELS)
        .map((name) => [name, backup?.collections?.[name]?.length ?? 0])
        .filter(([, count]) => count > 0);
    if (!counts.length) throw new Error('File này không phải bản sao lưu của FastAccounting');

    const createdAt = new Date(backup.meta?.created_at);
    return { name: file.name, backup, counts, createdAt: Number.isNaN(createdAt.getTime()) ? null : createdAt };
}

const describeResult = ({ added, updated, kept }) =>
    [added && `thêm ${added}`, updated && `ghi đè ${updated}`, kept && `giữ nguyên ${kept}`].filter(Boolean).join(', ');

const Rows = ({ rows }) => (
    <dl className="divide-y divide-slate-100 text-sm">
        {rows.map(([name, value]) => (
            <div key={name} className="flex items-baseline justify-between gap-3 py-2">
                <dt className="text-slate-600">{LABELS[name]}</dt>
                <dd className="text-right font-semibold tabular-nums text-slate-900">{value}</dd>
            </div>
        ))}
    </dl>
);

export default function BackupData() {
    const { user } = useAuth();
    const { showToast } = useToast();
    const queryClient = useQueryClient();
    const [file, setFile] = useState(null);
    const [isConfirming, setIsConfirming] = useState(false);

    const download = useMutation({
        mutationFn: async () => {
            const { blob, filename } = await exportBackupBundle();
            await saveFile(blob, filename || 'fastaccounting-backup.ejson.json');
        },
        onSuccess: () => showToast('Thành công', 'Đã tạo file sao lưu', 'success'),
        onError: (err) => showToast('Lỗi', getApiErrorMessage(err, 'Tải bản sao lưu'), 'error'),
    });

    const restore = useMutation({
        mutationFn: (pin) => importBackupBundle(file.backup, pin),
        onSuccess: () => {
            setIsConfirming(false);
            setFile(null);
            queryClient.invalidateQueries();
            showToast('Thành công', 'Đã khôi phục dữ liệu', 'success');
        },
        onError: (err) => showToast('Lỗi', getApiErrorMessage(err, 'Khôi phục dữ liệu'), 'error', 8000),
    });

    if (user?.role !== 'ADMIN') return <Navigate to="/overview" replace />;

    const handleFile = async (e) => {
        const picked = e.target.files?.[0];
        // Xóa giá trị để chọn lại đúng file vừa rồi vẫn nhận được
        e.target.value = '';
        if (!picked) return;
        restore.reset();
        try {
            setFile(await readBackupFile(picked));
        } catch (err) {
            setFile(null);
            showToast('Lỗi', err.message, 'error');
        }
    };

    const results = restore.data?.results;

    return (
        <div className="space-y-4 lg:space-y-5">
            <div>
                <h2 className="section-title">Sao lưu dữ liệu</h2>
                <p className="section-subtitle mt-1">Tải toàn bộ dữ liệu về máy và khôi phục lại khi cần</p>
            </div>

            <div className="grid items-start gap-4 lg:grid-cols-2 lg:gap-5">
                <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white" aria-labelledby="backup-download">
                    <div className="flex items-start gap-3 border-b border-slate-100 p-4 lg:px-5">
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-ink text-white"><DatabaseBackup size={20} aria-hidden /></span>
                        <div>
                            <h3 id="backup-download" className="font-bold">Tải bản sao lưu</h3>
                            <p className="mt-0.5 text-sm text-slate-600">Một file chứa dữ liệu của mọi năm làm việc.</p>
                        </div>
                    </div>
                    <div className="space-y-4 p-4 lg:p-5">
                        <ul className="grid grid-cols-2 gap-x-3 gap-y-2 text-sm text-slate-700">
                            {Object.entries(LABELS).map(([name, label]) => (
                                <li key={name} className="flex items-center gap-2"><Check size={16} className="shrink-0 text-emerald-600" aria-hidden />{label}</li>
                            ))}
                        </ul>
                        <p className="text-sm text-slate-500">
                            Không gồm ảnh chứng từ (vẫn nằm trên Google Drive) và kết nối Drive. File có thông tin khách hàng và tài khoản, nên cất ở nơi riêng tư.
                        </p>
                        <Button look="primary" icon={Download} loading={download.isPending} onClick={() => download.mutate()} className="w-full sm:w-auto">
                            {download.isPending ? 'Đang tạo file…' : 'Tải về máy'}
                        </Button>
                    </div>
                </section>

                <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white" aria-labelledby="backup-restore">
                    <div className="flex items-start gap-3 border-b border-slate-100 p-4 lg:px-5">
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-600"><History size={20} aria-hidden /></span>
                        <div>
                            <h3 id="backup-restore" className="font-bold text-slate-900">Khôi phục từ file</h3>
                            <p className="mt-0.5 text-sm text-slate-600">Thêm lại dữ liệu bị thiếu và đưa dữ liệu đã sửa về như trong file.</p>
                        </div>
                    </div>
                    <div className="space-y-4 p-4 lg:p-5">
                        <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-dashed border-slate-300 p-4 transition-colors focus-within:border-blue-500 focus-within:ring-2 focus-within:ring-blue-500/20 hover:bg-slate-50">
                            <FileJson size={24} className="shrink-0 text-blue-700" aria-hidden />
                            <span className="min-w-0 text-sm">
                                <span className="block break-all font-semibold text-slate-900">{file ? file.name : 'Chọn file sao lưu'}</span>
                                <span className="block text-slate-500">
                                    {file ? `${file.createdAt ? `Tạo lúc ${file.createdAt.toLocaleString('vi-VN')}. ` : ''}Bấm để đổi file` : 'File .json tải từ trang này'}
                                </span>
                            </span>
                            <input type="file" accept=".json,application/json" onChange={handleFile} className="sr-only" />
                        </label>

                        {file ? <Rows rows={file.counts} /> : null}
                        {results ? (
                            <div role="status">
                                <p className="text-sm font-bold text-emerald-700">Đã khôi phục xong</p>
                                <Rows rows={Object.entries(results).map(([name, result]) => [name, describeResult(result)])} />
                            </div>
                        ) : null}

                        <p className="text-sm text-slate-500">
                            Dữ liệu nhập sau ngày sao lưu không bị xóa. Nếu nhật ký trả tiền đã thay đổi sau ngày đó thì cần hủy các lần trả mới trước. Tài khoản đang có giữ nguyên mật khẩu và vai trò.
                        </p>
                        <Button look="danger" icon={History} disabled={!file} onClick={() => setIsConfirming(true)} className="w-full sm:w-auto">Khôi phục</Button>
                    </div>
                </section>
            </div>

            <DeleteConfirmationModal
                isOpen={isConfirming}
                onClose={() => setIsConfirming(false)}
                onConfirm={(pin) => restore.mutate(pin)}
                isDeleting={restore.isPending}
                verb="khôi phục"
                title="Khôi phục dữ liệu"
                warningMessage="Những bản ghi có trong file sẽ bị ghi đè về như lúc sao lưu, các chỗ đã sửa sau đó sẽ mất. Nên tải một bản sao lưu hiện tại trước khi tiếp tục."
            />
        </div>
    );
}
