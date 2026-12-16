/** Tên hiển thị của một ô nhập: lấy theo aria-label, nhãn nối bằng id, hoặc nhãn đứng gần nhất. */
export function fieldLabel(el) {
    let label = el.getAttribute('aria-label') || el.labels?.[0]?.textContent;
    for (let box = el.parentElement; !label && box && box !== el.form; box = box.parentElement) {
        label = box.querySelector('label')?.textContent;
    }
    return (label || 'Thông tin bắt buộc').replace(/\(.*?\)|[*:]/g, '').trim();
}

/** Gộp các ô chưa hợp lệ của một form thành tiêu đề và nội dung thông báo. */
export function describeInvalidFields(fields) {
    const missing = fields.filter((f) => f.validity.valueMissing).map((f) => f.label);
    const wrong = fields.filter((f) => !f.validity.valueMissing).map(({ label, validity, validationMessage, min, max }) => {
        if (validity.customError) return `${label}: ${validationMessage}`;
        if (validity.rangeUnderflow || validity.rangeOverflow) return `${label} phải từ ${min} đến ${max}`;
        return `${label} chưa đúng định dạng`;
    });
    return {
        title: missing.length ? 'Thiếu thông tin' : 'Thông tin chưa đúng',
        message: [missing.length && `Vui lòng nhập: ${missing.join(', ')}`, ...wrong].filter(Boolean).join('. '),
    };
}
