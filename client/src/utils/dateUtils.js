/** Ngày hôm nay theo giờ Việt Nam (UTC+7), dạng yyyy-mm-dd, không phụ thuộc giờ của máy. */
export const todayYmd = (now = new Date()) => new Date(now.getTime() + 7 * 3600_000).toISOString().slice(0, 10);

export const formatDate = (isoString) => {
    if (!isoString) return '';
    const date = new Date(isoString);
    if (isNaN(date.getTime())) return '';
    const day = date.getDate().toString().padStart(2, '0');
    const month = (date.getMonth() + 1).toString().padStart(2, '0');
    const year = date.getFullYear();
    return `${day}/${month}/${year}`;
};

export const parseDate = (dmyString) => {
    if (!dmyString) return '';
    const parts = dmyString.split('/');
    if (parts.length !== 3) return '';
    const [day, month, year] = parts;
    if (!day || !month || !year) return '';
    return `${year}-${month}-${day}`;
};

export const toDisplayDate = (ymdString) => {
    if (!ymdString) return '';
    const parts = ymdString.split('-'); // yyyy-mm-dd
    if (parts.length !== 3) return ymdString;
    const [year, month, day] = parts;
    return `${day}/${month}/${year}`;
};

export const isValidDate = (dmyString) => {
    if (!/^\d{2}\/\d{2}\/\d{4}$/.test(dmyString)) return false;
    const [day, month, year] = dmyString.split('/').map(Number);
    const date = new Date(year, month - 1, day);
    // Năm dưới 1900 gần như chắc chắn là gõ nhầm, vd 0226
    return year >= 1900 && date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
};

/** Định dạng chuỗi đang gõ thành dd/mm/yyyy; prev là chuỗi trước lần gõ này. */
export const maskDate = (input, prev = '') => {
    // Dán cả ngày như "5/3/2026"; bỏ qua khi đang xóa từng ký tự
    const full = input.trim().match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
    if (full && input.length !== prev.length - 1) {
        return `${full[1].padStart(2, '0')}/${full[2].padStart(2, '0')}/${full[3]}`;
    }
    // Gõ "5/" thì hiểu là "05/"
    const padded = input
        .replace(/^(\d)\/$/, (_, d) => `0${d}`)
        .replace(/^(\d{2})\/(\d)\/$/, (_, d, m) => `${d}0${m}`);
    const digits = padded.replace(/\D/g, '');
    if (digits.length > 8) return prev;
    const text = [digits.slice(0, 2), digits.slice(2, 4), digits.slice(4)].filter(Boolean).join('/');
    const growing = digits.length > prev.replace(/\D/g, '').length;
    return growing && (digits.length === 2 || digits.length === 4) ? `${text}/` : text;
};
