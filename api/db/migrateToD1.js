/** Kiểm tra, ghi và đối chiếu dữ liệu khi chuyển giữa MongoDB và D1. Thông báo chỉ nêu mã và tên trường, không in giá trị. */
import { acquireMoneyLock, releaseMoneyLock } from '../middleware/moneyLock.js';
import { buildCustomerIdResolver, calculateCustomerDebt } from '../utils/customerHelpers.js';
import { vnDay } from '../utils/interest.js';
import { linesByTransaction } from '../utils/payments.js';
import { d1Batch } from './d1Client.js';
import { columnsOf, kindOf, LEGACY_FIELDS, replaceStatement } from './d1ModelFactory.js';
import { useFakeD1 } from './d1TestDb.js';
import { BACKUP_COLLECTIONS, getDriveOAuthConfigModel } from './models.js';
import { restoreTogether } from './writeTogether.js';

/** Các bảng cần chuyển. Token Google Drive chuyển thẳng sang D1, không ghi ra file. */
export const MIGRATE_COLLECTIONS = { ...BACKUP_COLLECTIONS, drive_oauth_config: getDriveOAuthConfigModel };

/** D1 chỉ nhận dòng dưới 2 MB; chừa lại một ít. */
const MAX_ROW_BYTES = 1_900_000;

const schemaOf = (name) => MIGRATE_COLLECTIONS[name]().schema;
const isEmpty = (value) => value === null || value === undefined;

/** Đưa giá trị về dạng so sánh được, phân biệt ngày với chuỗi. */
function normalize(value) {
    if (value instanceof Date) return { $date: value.getTime() };
    if (value?._bsontype === 'ObjectId') return String(value);
    if (Array.isArray(value)) return value.map(normalize);
    if (value && typeof value === 'object') {
        return Object.fromEntries(Object.keys(value).sort().filter((key) => value[key] !== undefined).map((key) => [key, normalize(value[key])]));
    }
    return value;
}
const same = (a, b) => JSON.stringify(normalize(a)) === JSON.stringify(normalize(b));

const TYPE_OK = {
    String: (value) => typeof value === 'string' || value?._bsontype === 'ObjectId',
    Number: (value) => Number.isFinite(value),
    Date: (value) => value instanceof Date && !Number.isNaN(value.getTime()),
    Boolean: (value) => typeof value === 'boolean',
    JSON: (value) => typeof value === 'object',
};

/** Lỗi của dữ liệu nguồn mà ràng buộc trong D1 không tự phát hiện được. */
function checkRows(name, docs) {
    const problems = [];
    const schema = schemaOf(name);
    const columns = new Set(columnsOf(schema));
    const seen = new Set();
    for (const doc of docs) {
        const label = `${name} ${doc._id}`;
        if (seen.has(String(doc._id))) problems.push(`${label}: trùng _id sau khi đổi sang chuỗi`);
        seen.add(String(doc._id));
        for (const [column, value] of Object.entries(doc)) {
            if (isEmpty(value) || column === '__v' || LEGACY_FIELDS.has(`${name}.${column}`)) continue;
            if (!columns.has(column)) problems.push(`${label}: trường lạ "${column}"`);
            else if (!TYPE_OK[kindOf(schema, column)](value)) problems.push(`${label}: sai kiểu ở "${column}"`);
        }
        if (name === 'transactions' && isEmpty(doc.working_year)) problems.push(`${label}: thiếu năm làm việc, chạy npm run backfill:working-year trước`);
        if (Buffer.byteLength(JSON.stringify(doc)) > MAX_ROW_BYTES) problems.push(`${label}: quá lớn so với giới hạn 2 MB của D1`);
    }
    return problems;
}

/** So từng trường của từng bản ghi; trường nguồn không có thì đích phải trống hoặc mang giá trị mặc định của schema. */
export function compareTables(source, target) {
    const problems = [];
    for (const [name, docs] of Object.entries(source)) {
        const schema = schemaOf(name);
        const rows = new Map(target[name].map((row) => [String(row._id), row]));
        if (docs.length !== target[name].length) problems.push(`${name}: nguồn có ${docs.length} bản ghi, đích có ${target[name].length}`);
        for (const doc of docs) {
            const row = rows.get(String(doc._id));
            if (!row) {
                problems.push(`${name} ${doc._id}: không có ở đích`);
                continue;
            }
            for (const column of columnsOf(schema)) {
                const missing = isEmpty(doc[column]);
                if (missing && isEmpty(row[column])) continue;
                const expected = missing ? schema.paths[column].getDefault() : doc[column];
                if (!same(expected, row[column])) problems.push(`${name} ${doc._id}: lệch trường "${column}"`);
            }
        }
    }
    return problems;
}

/** Công nợ từng khách theo từng năm, tính bằng các hàm của API. Khóa là "năm/mã khách". */
export function debtsByCustomer({ customers, transactions, payments }, asOf = vnDay()) {
    const resolver = buildCustomerIdResolver(customers);
    const debts = {};
    for (const [year, rows] of Map.groupBy(transactions, (tx) => tx.working_year)) {
        const lineMap = linesByTransaction(payments.filter((payment) => payment.working_year === year && isEmpty(payment.voided_at)));
        const byCustomer = Map.groupBy(rows, (tx) => resolver[String(tx.customer_id).trim()] ?? String(tx.customer_id));
        for (const [customer, txs] of byCustomer) debts[`${year}/${customer}`] = calculateCustomerDebt(txs, asOf, lineMap);
    }
    return debts;
}

/** Đọc lại toàn bộ nơi lưu đang chọn rồi so số bản ghi, từng trường và công nợ từng khách với dữ liệu nguồn. */
export async function verifyCopy(source) {
    const target = await readTables();
    const asOf = vnDay();
    const [before, after] = [debtsByCustomer(source, asOf), debtsByCustomer(target, asOf)];
    const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])];
    return [
        ...compareTables(source, target),
        ...keys.filter((key) => !same(before[key], after[key])).map((key) => `Công nợ lệch: ${key}`),
    ];
}

/** Đọc mọi bảng cần chuyển từ nơi lưu đang chọn. */
export async function readTables() {
    const tables = {};
    for (const [name, getModel] of Object.entries(MIGRATE_COLLECTIONS)) tables[name] = await getModel().find().lean();
    return tables;
}

/** Tạm dùng SQLite trong bộ nhớ thay cho D1, xong thì trả lại cấu hình cũ. */
async function withMemoryD1(work) {
    const { fetch } = globalThis;
    const saved = Object.fromEntries(['DATA_STORE', 'D1_GATEWAY_URL', 'D1_GATEWAY_SECRET'].map((key) => [key, process.env[key]]));
    const sqlite = useFakeD1();
    try {
        return await work();
    } finally {
        globalThis.fetch = fetch;
        for (const [key, value] of Object.entries(saved)) {
            if (value === undefined) delete process.env[key];
            else process.env[key] = value;
        }
        sqlite.close();
    }
}

/** Chuyển thử vào bộ nhớ với đúng schema của D1, trả về mọi lỗi tìm thấy; không ghi gì ra ngoài. */
export async function rehearse(source) {
    const problems = Object.entries(source).flatMap(([name, docs]) => checkRows(name, docs));
    const known = buildCustomerIdResolver(source.customers);
    for (const name of ['transactions', 'payments']) {
        for (const doc of source[name]) {
            if (!known[String(doc.customer_id).trim()]) problems.push(`${name} ${doc._id}: không tìm thấy khách của bản ghi này`);
        }
    }
    return withMemoryD1(async () => {
        const failed = [];
        for (const [name, docs] of Object.entries(source)) {
            for (const doc of docs) {
                // Ghi từng bản ghi để liệt kê hết lỗi trong một lần chạy
                try {
                    await d1Batch([replaceStatement(MIGRATE_COLLECTIONS[name](), doc)]);
                } catch (error) {
                    failed.push(`${name} ${doc._id}: ${error.message}`);
                }
            }
        }
        // Đã có lỗi thì chắc chắn lệch, không cần liệt kê thêm
        return problems.length || failed.length ? [...problems, ...failed] : verifyCopy(source);
    });
}

const restoreAll = (source, lock) => restoreTogether(Object.entries(source).map(([name, docs]) => ({
    model: MIGRATE_COLLECTIONS[name](),
    ops: docs.map((replacement) => ({ replaceOne: { replacement } })),
})), lock);

/** Ghi tất cả vào D1 trong một transaction; D1 đã có dữ liệu thì dừng. */
export async function copyToD1(source) {
    const lock = await acquireMoneyLock();
    try {
        for (const [name, rows] of Object.entries(await readTables())) {
            if (rows.length) throw new Error(`D1 đã có dữ liệu ở bảng ${name}, chưa ghi gì. Chỉ chuyển vào database trống.`);
        }
        await restoreAll(source, lock);
    } finally {
        await releaseMoneyLock(lock);
    }
}

/** Ghi tất cả vào database MongoDB đang kết nối, tạo index trước; database đã có bảng thì dừng. */
export async function copyToMongo(source) {
    const { db, name } = MIGRATE_COLLECTIONS.users().db;
    if ((await db.listCollections({}, { nameOnly: true }).toArray()).length) {
        throw new Error(`Database MongoDB "${name}" đã có dữ liệu, chưa ghi gì. Chỉ chuyển vào database mới.`);
    }
    for (const getModel of Object.values(MIGRATE_COLLECTIONS)) {
        // 197: hai bảng cấu hình khai báo thừa index trên _id, MongoDB vốn đã có sẵn
        await getModel().createIndexes().catch((error) => { if (error.code !== 197) throw error; });
    }
    await restoreAll(source);
}

/** Các bảng đã đổi giữa hai lần đọc nguồn, tức là có người ghi trong lúc chuyển. */
export const changedTables = (before, after) => Object.keys(before).filter((name) => {
    const sorted = (rows) => rows.map((row) => JSON.stringify(normalize(row))).sort();
    return !same(sorted(before[name]), sorted(after[name]));
});

const MAX_SHOWN = 50;

/** In danh sách lỗi rồi dừng. */
export function stopOn(problems, message) {
    if (!problems.length) return;
    problems.slice(0, MAX_SHOWN).forEach((problem) => console.error(`  - ${problem}`));
    if (problems.length > MAX_SHOWN) console.error(`  ... và ${problems.length - MAX_SHOWN} lỗi khác`);
    throw new Error(message);
}

/** In số bản ghi từng bảng và tổng công nợ từng năm để so với web. */
export function printTotals(source) {
    const money = (value) => Math.round(value).toLocaleString('vi-VN');
    for (const [name, docs] of Object.entries(source)) console.log(`  ${name}: ${docs.length}`);
    const years = Map.groupBy(Object.entries(debtsByCustomer(source)), ([key]) => key.split('/')[0]);
    for (const [year, rows] of [...years].sort()) {
        const sum = (field) => money(rows.reduce((total, [, debt]) => total + debt[field], 0));
        console.log(`  Năm ${year}: ${rows.length} khách, gốc ${sum('lifetimePrincipal')}, lãi ${sum('lifetimeInterest')}, đã thu ${sum('collected')}, còn nợ ${sum('totalDebt')}`);
    }
}
