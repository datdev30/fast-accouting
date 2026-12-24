const LABELS = {
    username: 'Tên đăng nhập', display_name: 'Tên hiển thị', role: 'Vai trò',
    id: 'Mã', ids: 'Các mã', code: 'Mã', name: 'Tên', contact_info: 'Liên hệ', description: 'Mô tả', rate_per_month: 'Lãi suất/tháng (%)',
    customer_id: 'Khách hàng', customer_ids: 'Các khách hàng', type: 'Loại', amount: 'Số tiền', content: 'Nội dung', status: 'Trạng thái', note: 'Ghi chú',
    transaction_date: 'Ngày giao dịch', payment_date: 'Ngày trả', closed_at: 'Ngày tất toán', replaces: 'Thay cho lần trả',
    interest_paid: 'Trừ lãi', principal_paid: 'Trừ gốc', debt_after: 'Còn nợ sau đó', count: 'Số khoản', deleted: 'Số dòng đã xóa',
    bank_code: 'Mã ngân hàng', bank_name: 'Ngân hàng', account_number: 'Số tài khoản', account_holder: 'Chủ tài khoản', default_add_info: 'Nội dung chuyển khoản',
    title: 'Tiêu đề', message: 'Nội dung', level: 'Mức độ', is_active: 'Đang bật', starts_at: 'Bắt đầu', ends_at: 'Kết thúc',
    version: 'Phiên bản', year: 'Năm', current_working_year: 'Năm làm việc', to_year: 'Sang năm',
};
const MONEY = new Set(['amount', 'interest_paid', 'principal_paid', 'debt_after']);
const VALUES = { OPEN: 'Chưa trả', PAID: 'Đã trả', ADMIN: 'Quản trị viên', SALE: 'Nhân viên bán hàng' };
const RESULT_FIELDS = ['interest_paid', 'principal_paid', 'debt_after', 'count', 'deleted'];
const SECRETS = { password: 'Mật khẩu', pin: 'Mã PIN', refresh_token: 'Khóa Google Drive' };

const timeFormat = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});

/** Ngày và giờ Việt Nam tới từng giây: { day: '24/12/2026', time: '14:05:09' }. */
export function auditTime(value) {
    const [day, time] = timeFormat.format(new Date(value)).split(', ');
    return { day, time };
}

/** Gom các dòng liền nhau theo ngày: [{ day, items }]. */
export function groupByDay(logs) {
    const groups = [];
    for (const log of logs) {
        const { day } = auditTime(log.at);
        if (groups.at(-1)?.day !== day) groups.push({ day, items: [] });
        groups.at(-1).items.push(log);
    }
    return groups;
}

/** Tên ngắn của thiết bị, ví dụ "Chrome trên Windows". */
export function deviceName(userAgent) {
    const ua = userAgent ?? '';
    const find = (list) => list.find(([pattern]) => pattern.test(ua))?.[1];
    const system = find([[/iPhone/, 'iPhone'], [/iPad/, 'iPad'], [/Android/, 'Android'], [/Windows/, 'Windows'], [/Mac OS/, 'Mac'], [/Linux/, 'Linux']]);
    if (/; wv\)/.test(ua)) return 'App Android';
    const browser = find([[/Edg\//, 'Edge'], [/OPR\//, 'Opera'], [/coc_coc/i, 'Cốc Cốc'], [/Firefox\/|FxiOS/, 'Firefox'], [/Chrome\/|CriOS/, 'Chrome'], [/Safari\//, 'Safari']]);
    if (!browser) return 'Thiết bị không rõ';
    return system ? `${browser} trên ${system}` : browser;
}

/** Tách đối tượng thành mã và phần dễ đọc; chỉ có mã khách thì thêm tên khách. */
export function splitSubject(subject, customerNames = new Map()) {
    const parts = String(subject ?? '').split(' · ').filter(Boolean);
    const code = /^([A-Z]{2}\d|TT\d)/.test(parts[0] ?? '') ? parts.shift() : null;
    const hasName = parts.some((part) => !part.endsWith('đ'));
    const name = !hasName && customerNames.get(code);
    return { code, text: [...(name ? [name] : []), ...parts].join(' · ') };
}

/** Giá trị một trường để hiện cho người đọc. */
function show(key, value, customerNames) {
    if (value === null || value === undefined || value === '') return '';
    if (key === 'customer_id') return customerNames.get(value) ? `${customerNames.get(value)} (${value})` : String(value);
    if (typeof value === 'boolean') return value ? 'Có' : 'Không';
    if (MONEY.has(key)) return `${Number(value).toLocaleString('vi-VN')} ₫`;
    if (Array.isArray(value)) return value.map(String).join(', ');
    if (typeof value === 'object') return JSON.stringify(value);
    const date = /^(\d{4})-(\d{2})-(\d{2})(T00:00:00.*)?$/.exec(value);
    return date ? `${date[3]}/${date[2]}/${date[1]}` : VALUES[value] ?? String(value);
}

/**
 * Nội dung để hiện trong khung chi tiết.
 *   fields: [{ key, label, before?, after }]; thao tác sửa chỉ gồm trường đã đổi và có before
 *   removed: các bản ghi đã xóa hoặc đã tất toán [{ id, title, note, value }]
 *   edited: có phải thao tác sửa không
 */
export function auditContent(log, customerNames = new Map()) {
    const { request, before, result, method, path = '' } = log ?? {};
    const plain = (value) => value && typeof value === 'object' && !Array.isArray(value);
    const labelled = (source) => Object.keys(LABELS)
        .filter((key) => plain(source) && key in source)
        .map((key) => ({ key, label: LABELS[key], after: show(key, source[key], customerNames) }))
        .filter((field) => field.after);
    const secrets = Object.keys(SECRETS)
        .filter((key) => key !== 'pin' && plain(request) && request[key] && !path.includes('/auth/'))
        .map((key) => ({ key, label: SECRETS[key], after: 'Đã đặt mới' }));

    const rows = Array.isArray(before) ? before : before?.customer ? before.transactions ?? [] : [];
    const removed = rows.map((row) => ({
        id: row._id ?? row.id,
        title: row.content?.trim() || row.id,
        note: show('transaction_date', row.transaction_date, customerNames),
        value: show('amount', row.amount, customerNames),
    }));

    if (['PATCH', 'PUT'].includes(method) && plain(before)) {
        const fields = labelled({ ...request, id: undefined })
            .concat(Object.keys(LABELS).filter((key) => plain(request) && key in request && !show(key, request[key], customerNames)).map((key) => ({ key, label: LABELS[key], after: '' })))
            .map((field) => ({ ...field, before: show(field.key, before[field.key], customerNames) }))
            .filter((field) => field.before !== field.after);
        return { fields: [...fields, ...secrets], removed: [], edited: true };
    }
    if (/\/delete/.test(path) && plain(before)) return { fields: labelled(before.customer ?? before), removed, edited: false };
    const outcome = plain(result) ? Object.fromEntries(RESULT_FIELDS.filter((key) => key in result).map((key) => [key, result[key]])) : {};
    // Hủy lần trả chỉ gửi lên mã, nên lấy khách, số tiền và ngày từ dữ liệu trước đó
    const voided = path.endsWith('/payments/void') && plain(before)
        ? { customer_id: before.customer?.id, amount: before.amount, payment_date: before.payment_date } : {};
    return { fields: path.includes('/auth/log') ? [] : [...labelled({ ...request, ...voided, ...outcome }), ...secrets], removed, edited: false };
}
