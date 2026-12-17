const WIDTH = 794; // khổ A4, bằng bề rộng trang của bản xem trước
const MAX_PIXELS = 16_700_000; // quá mức này Safari trên iPhone, iPad trả về ảnh trống
const MAX_HEIGHT = 32_000;

/** Độ nét của ảnh: gấp đôi màn hình, phiếu quá dài thì giảm dần cho vừa giới hạn của trình duyệt. */
export const imageScale = (width, height) =>
    Math.min(2, MAX_HEIGHT / height, Math.sqrt(MAX_PIXELS / (width * height)));

const toDataUrl = async (url) => {
    const blob = await (await fetch(url)).blob();
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(blob);
    });
};

/** CSS của trang kèm các font đang dùng nhúng thẳng vào, vì ảnh SVG không tự tải được file ngoài. */
async function pageCss() {
    const fontKey = (f) => [f.family ?? f.fontFamily, f.weight ?? f.fontWeight, f.unicodeRange || 'U+0-10FFFF'].join().replace(/["'\s]/g, '').toLowerCase();
    const loaded = new Set([...document.fonts].filter((f) => f.status === 'loaded').map(fontKey));
    const rules = [...document.styleSheets].flatMap((sheet) => [...sheet.cssRules].map((rule) => ({ rule, base: sheet.href ?? location.href })));

    const css = await Promise.all(rules.map(async ({ rule, base }) => {
        if (!(rule instanceof CSSFontFaceRule)) return rule.cssText;
        const path = loaded.has(fontKey(rule.style)) && rule.cssText.match(/url\("?([^")]+)"?\)/)?.[1];
        return path ? rule.cssText.replace(path, await toDataUrl(new URL(path, base))) : '';
    }));
    return css.join('\n');
}

/** Chụp bản xem trước thành một ảnh liền, không chia trang. type là 'png' hoặc 'jpeg'. */
export async function nodeToImage(node, type) {
    await document.fonts.ready;
    const height = node.offsetHeight;
    const css = document.createElement('style');
    css.textContent = await pageCss();

    // Dựng lại các khung bao ngoài để phiếu nhận đúng font, màu như trên màn hình
    const page = ['print-preview-frame__scale', 'print-preview-frame', 'accounting-app'].reduce((child, className) => {
        const box = document.createElement('div');
        box.className = className;
        box.style.cssText = `display:block;position:static;transform:none;overflow:visible;width:${WIDTH}px;background:#fff`;
        box.append(child);
        return box;
    }, node.cloneNode(true));
    // Khoảng cách đổi theo cỡ màn hình, lấy đúng giá trị đang hiển thị
    page.style.setProperty('--spacing', getComputedStyle(node).getPropertyValue('--spacing'));
    page.prepend(css);

    // Ký tự điều khiển dán từ Excel, Word làm hỏng XML
    const html = new XMLSerializer().serializeToString(page).replace(/(?![\t\n\r])\p{Cc}/gu, '');
    const image = new Image();
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
        `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${height}"><foreignObject width="100%" height="100%">${html}</foreignObject></svg>`
    )}`;
    await image.decode();

    const scale = imageScale(WIDTH, height);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(WIDTH * scale);
    canvas.height = Math.round(height * scale);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);

    const blob = await new Promise((resolve) => canvas.toBlob(resolve, `image/${type}`, 0.92));
    if (!blob) throw new Error('Không tạo được ảnh');
    return blob;
}
