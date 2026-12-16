export const REPORT_KEYS = ['debt-report', 'overview-summary'];

const storageKey = (key) => `report-cache:${key}`;

/** Lưu số liệu mới nhất xuống máy; bỏ qua khi đã đăng xuất. */
export function saveReport(key, data, updatedAt) {
    try {
        if (localStorage.getItem('token')) localStorage.setItem(storageKey(key), JSON.stringify({ data, updatedAt }));
    } catch {
        // Bộ nhớ đầy hoặc bị chặn thì lần sau tải lại từ máy chủ
    }
}

/** Nạp lại số liệu đã lưu khi mở app. */
export function restoreReports(apply) {
    try {
        if (!localStorage.getItem('token')) return clearReports();
        REPORT_KEYS.forEach((key) => {
            const saved = JSON.parse(localStorage.getItem(storageKey(key)));
            if (saved?.data) apply(key, saved.data, saved.updatedAt);
        });
    } catch {
        clearReports();
    }
}

/** Xóa số liệu đã lưu khi đăng xuất hoặc hết phiên. */
export function clearReports() {
    try {
        REPORT_KEYS.forEach((key) => localStorage.removeItem(storageKey(key)));
    } catch {
        // Không truy cập được bộ nhớ thì cũng không có gì để xóa
    }
}
