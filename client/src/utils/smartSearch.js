const MARKS = /\p{M}/gu;
const SEPARATORS = /[^\p{L}\p{N}]+/u;

/** Tách thành các từ chữ thường; các cụm số viết rời như "0912 345 678" được ghép liền. */
const toWords = (text) =>
    String(text ?? '').normalize('NFC').toLowerCase().replace(/(\d)[\s.-]+(?=\d)/g, '$1').split(SEPARATORS).filter(Boolean);

/** Bỏ dấu, coi đ là d và y là i, để "thuy", "thủy", "Thuỷ" hay "Lý", "Lí" là một. */
const plain = (word) => word.normalize('NFD').replace(MARKS, '').replace(/đ/g, 'd').replace(/y/g, 'i');

/** Giữ dấu nhưng bỏ qua vị trí đặt dấu: "thủy" và "thuỷ" cho cùng kết quả, "thúy" thì khác. */
const toned = (word) => {
    const full = word.normalize('NFD');
    return full.replace(MARKS, '') + (full.match(MARKS) ?? []).sort().join('');
};

/** Hai tên có phải là một hay không, bỏ qua hoa thường, khoảng trắng, dấu câu và cách đặt dấu. */
export const isSameName = (a, b) => toWords(a).map(toned).join(' ') === toWords(b).map(toned).join(' ');

/** Độ khớp của một từ cần tìm: 0 đúng cả dấu, 1 đúng chữ, 2 đầu từ, 3 giữa từ, -1 không có. */
function wordScore(query, words) {
    let best = -1;
    for (const word of words) {
        const at = word.plain.indexOf(query.plain);
        if (at < 0) continue;
        const score = word.toned === query.toned ? 0 : word.plain === query.plain ? 1 : at === 0 ? 2 : 3;
        if (best < 0 || score < best) best = score;
    }
    return best;
}

/**
 * Tìm không phân biệt dấu, hoa thường và thứ tự từ; kết quả khớp nhất đứng trước.
 * Không có kết quả nào thì thử chữ cái đầu của các từ, vd "cn" ra "Chú Nhân".
 *
 * @param {Array} items
 * @param {string} query
 * @param {(item) => Array<string>} getFields Các trường được tìm; trường đầu tiên là tên
 */
export function smartSearch(items, query, getFields) {
    const index = (text) => toWords(text).map((word) => ({ plain: plain(word), toned: toned(word) }));
    const wanted = index(query);
    if (!items || wanted.length === 0) return items ?? [];

    const matches = [];
    for (const item of items) {
        const words = getFields(item).flatMap(index);
        const scores = wanted.map((word) => wordScore(word, words));
        if (!scores.includes(-1)) matches.push({ item, score: scores.reduce((sum, n) => sum + n, 0) });
    }
    if (matches.length) return matches.sort((a, b) => a.score - b.score).map(({ item }) => item);

    const initials = wanted.map((word) => word.plain).join('');
    if (initials.length < 2) return [];
    return items.filter((item) => index(getFields(item)[0]).map((word) => word.plain[0]).join('').includes(initials));
}
