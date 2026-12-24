/**
 * Model chạy trên Cloudflare D1, dùng giống model Mongoose trong các route.
 * Schema Mongoose vẫn lo ép kiểu, giá trị mặc định và kiểm tra dữ liệu; chỉ phần đọc ghi chuyển sang SQL.
 */
import { APIError, ErrorCodes } from '../utils/errors.js';
import { d1Batch, D1Error } from './d1Client.js';

const COMPARE = { $gt: '>', $gte: '>=', $lt: '<', $lte: '<=' };
/** Các trường ngày nằm trong cột JSON, cần đổi lại thành Date khi đọc. */
const JSON_DATES = new Set(['since', 'transaction_date', 'payment_date', 'replaced_at']);

/** Trường của phiên bản cũ, không còn dùng nên không đưa sang D1. */
export const LEGACY_FIELDS = new Set(['users.session_token', 'customers.working_year']);

const WRITER = Symbol('D1 writer');

/** Câu lệnh lưu một document D1, null nếu không có gì để ghi. Dùng khi gom nhiều lần ghi vào một transaction. */
export const saveStatement = (doc) => doc[WRITER]();

/** Câu lệnh xóa mọi bản ghi khớp điều kiện. */
export const deleteStatement = (model, filter) => model[WRITER].remove(filter, '');

/** Câu lệnh ghi đè nguyên một bản ghi theo _id, chưa có thì thêm mới. Dùng khi khôi phục và chuyển dữ liệu. */
export const replaceStatement = (model, doc) => model[WRITER].replace(doc);

/** Đánh dấu document đã khớp với database sau khi ghi xong. */
export function markSaved(doc) {
    doc.$__reset();
    doc.isNew = false;
}

const quote = (name) => `"${name}"`;
const isOperators = (value) => value?.constructor === Object && Object.keys(value).some((key) => key.startsWith('$'));

/** Kiểu lưu của một cột, suy ra từ schema Mongoose; cột không có trong schema thì báo lỗi. */
export function kindOf(schema, column) {
    const type = Object.hasOwn(schema.paths, column) && column !== '__v' && schema.paths[column].instance;
    if (!type) throw new D1Error(`Unknown column ${schema.options.collection}.${column}`);
    if (column === '_id' || type === 'ObjectId') return 'String';
    return ['String', 'Number', 'Date', 'Boolean'].includes(type) ? type : 'JSON';
}

export const columnsOf = (schema) => Object.keys(schema.paths).filter((column) => column !== '__v');

function encode(schema, column, value) {
    const kind = kindOf(schema, column);
    if (value === null || value === undefined) return null;
    if (kind === 'String') return String(value);
    if (kind === 'Date') {
        const date = new Date(value);
        if (Number.isNaN(date.getTime())) throw new D1Error(`Invalid date for ${schema.options.collection}.${column}`);
        return date.toISOString();
    }
    if (kind === 'Boolean') return value ? 1 : 0;
    if (kind === 'JSON') return JSON.stringify(value);
    const number = Number(value);
    if (!Number.isFinite(number)) throw new D1Error(`Invalid number for ${schema.options.collection}.${column}`);
    return number;
}

/** Đổi một dòng SQL về dạng Mongoose trả ra khi lean(). */
function decodeRow(schema, row) {
    const doc = {};
    for (const [column, value] of Object.entries(row)) {
        if (value === null) {
            // MongoDB không có khái niệm cột trống: chỉ trường mặc định null mới được trả ra null
            if (schema.paths[column].defaultValue === null) doc[column] = null;
            continue;
        }
        const kind = kindOf(schema, column);
        if (kind === 'Date') doc[column] = new Date(value);
        else if (kind === 'Boolean') doc[column] = value === 1;
        else if (kind === 'JSON') doc[column] = JSON.parse(value, (key, item) => (JSON_DATES.has(key) && item ? new Date(item) : item));
        else doc[column] = value;
    }
    return doc;
}

/** Dịch điều kiện lọc kiểu MongoDB sang SQL; gặp toán tử chưa hỗ trợ thì báo lỗi thay vì bỏ qua. */
function toWhere(schema, filter, params) {
    const all = (parts, joiner) => {
        if (!Array.isArray(parts) || parts.length === 0) throw new D1Error('$and/$or needs a non-empty array');
        return `(${parts.map((part) => toWhere(schema, part, params)).join(joiner)})`;
    };
    const clauses = Object.entries(filter).flatMap(([key, value]) => {
        if (key === '$or') return all(value, ' OR ');
        if (key === '$and') return all(value, ' AND ');
        kindOf(schema, key);
        const bind = (item) => {
            params.push(encode(schema, key, item));
            return '?';
        };
        // Thiếu giá trị lọc thì không khớp gì, để không xóa hay sửa nhầm bản ghi có cột trống
        if (value === undefined) return '0';
        if (value === null) return `${quote(key)} IS NULL`;
        if (!isOperators(value)) return `${quote(key)} = ${bind(value)}`;
        return Object.entries(value).map(([operator, operand]) => {
            if (COMPARE[operator]) return `${quote(key)} ${COMPARE[operator]} ${bind(operand)}`;
            if (operator === '$in') {
                // Truyền cả danh sách thành một tham số vì D1 chỉ nhận 100 tham số mỗi câu
                params.push(JSON.stringify(operand.map((item) => encode(schema, key, item))));
                return `${quote(key)} IN (SELECT value FROM json_each(?))`;
            }
            throw new D1Error(`Unsupported operator ${operator}`);
        });
    });
    return clauses.length ? clauses.join(' AND ') : '1';
}

export function createD1Model(Base) {
    const { schema } = Base;
    const table = quote(schema.options.collection);

    /** Câu INSERT hoặc UPDATE cho một document, chỉ gồm cột đã đổi; null nếu không có gì để ghi. */
    async function writeStatement(doc) {
        if (!doc.isNew && !doc.isModified()) return null;
        if (schema.options.timestamps) {
            const now = new Date();
            doc.set(doc.isNew ? { createdAt: doc.createdAt ?? now, updatedAt: now } : { updatedAt: now });
        }
        await doc.validate();
        const values = doc.toObject({ virtuals: false, minimize: false });
        const columns = doc.isNew
            ? columnsOf(schema).filter((column) => values[column] !== undefined)
            : [...new Set(doc.directModifiedPaths().map((path) => path.split('.')[0]))];
        const params = columns.map((column) => encode(schema, column, values[column]));
        if (doc.isNew) {
            return { sql: `INSERT INTO ${table} (${columns.map(quote).join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`, params };
        }
        return { sql: `UPDATE ${table} SET ${columns.map((column) => `${quote(column)} = ?`).join(', ')} WHERE "_id" = ?`, params: [...params, String(doc._id)] };
    }

    async function save(docs) {
        const statements = [];
        for (const doc of docs) {
            const statement = await writeStatement(doc);
            if (statement) statements.push(statement);
        }
        if (!statements.length) return;
        const results = await d1Batch(statements);
        if (results.some((result) => result.changes === 0)) throw new D1Error('Document no longer exists');
        docs.forEach(markSaved);
    }

    const withSave = (doc) => Object.defineProperties(doc, {
        save: { value: async () => { await save([doc]); return doc; } },
        [WRITER]: { value: () => writeStatement(doc) },
    });

    const Model = function D1Model(data) {
        return withSave(new Base(data));
    };

    class Query {
        constructor(filter, single) {
            Object.assign(this, { filter, single, order: {}, fields: null, isLean: false });
        }

        sort(order) { this.order = order; return this; }

        select(fields) { this.fields = fields.split(/\s+/).filter(Boolean); return this; }

        lean() { this.isLean = true; return this; }

        async exec() {
            const params = [];
            const columns = this.fields ? [...new Set(['_id', ...this.fields])] : columnsOf(schema);
            const order = Object.entries(this.order).map(([column, direction]) => {
                kindOf(schema, column);
                return `${quote(column)} ${direction < 0 ? 'DESC' : 'ASC'}`;
            });
            columns.forEach((column) => kindOf(schema, column));
            const sql = `SELECT ${columns.map(quote).join(', ')} FROM ${table} WHERE ${toWhere(schema, this.filter, params)} ORDER BY ${[...order, 'rowid'].join(', ')}${this.single ? ' LIMIT 1' : ''}`;
            const [{ rows }] = await d1Batch([{ sql, params }]);
            const docs = rows.map((row) => decodeRow(schema, row));
            const projection = this.fields && Object.fromEntries(columns.map((column) => [column, 1]));
            const result = this.isLean ? docs : docs.map((doc) => withSave(Base.hydrate(doc, projection)));
            return this.single ? result[0] ?? null : result;
        }

        then(resolve, reject) { return this.exec().then(resolve, reject); }
    }

    Model.schema = schema;
    Model.find = (filter = {}) => new Query(filter, false);
    Model.findOne = (filter = {}) => new Query(filter, true);
    Model.findById = (id) => new Query({ _id: id }, true);

    Model.create = async (data) => new Model(data).save();

    /** Ghi nhiều bản ghi trong một transaction: lỗi một bản thì không ghi bản nào. */
    Model.insertMany = async (rows) => {
        const docs = rows.map((row) => new Model(row));
        await save(docs);
        return docs;
    };

    Model[WRITER] = {
        remove(filter, limit) {
            const params = [];
            return { sql: `DELETE FROM ${table} WHERE rowid IN (SELECT rowid FROM ${table} WHERE ${toWhere(schema, filter, params)}${limit})`, params };
        },
        replace(doc) {
            const name = schema.options.collection;
            const present = Object.keys(doc).filter((column) => doc[column] !== null && doc[column] !== undefined && column !== '__v' && !LEGACY_FIELDS.has(`${name}.${column}`));
            const unknown = present.filter((column) => !columnsOf(schema).includes(column));
            if (unknown.length) throw new APIError(`Bảng "${name}" không có chỗ lưu trường: ${unknown.join(', ')}`, 400, ErrorCodes.VALIDATION_ERROR);
            // Cột không có trong bản ghi nhận giá trị mặc định, kể cả khi ghi đè
            const updates = columnsOf(schema).filter((column) => column !== '_id').map((column) => `${quote(column)} = excluded.${quote(column)}`);
            return {
                sql: `INSERT INTO ${table} (${present.map(quote).join(', ')}) VALUES (${present.map(() => '?').join(', ')}) ON CONFLICT("_id") DO UPDATE SET ${updates.join(', ')}`,
                params: present.map((column) => encode(schema, column, doc[column])),
            };
        },
    };
    const remove = async (filter, limit) => {
        const [{ changes }] = await d1Batch([Model[WRITER].remove(filter, limit)]);
        return { deletedCount: changes };
    };
    Model.deleteOne = (filter) => remove(filter, ' LIMIT 1');
    Model.deleteMany = (filter) => remove(filter, '');

    Model.distinct = async (column) => {
        kindOf(schema, column);
        const [{ rows }] = await d1Batch([{ sql: `SELECT DISTINCT ${quote(column)} FROM ${table} WHERE ${quote(column)} IS NOT NULL`, params: [] }]);
        return rows.map((row) => decodeRow(schema, row)[column]);
    };

    /** Sửa một bản ghi trong một câu lệnh nên $inc không bị cấp trùng số; luôn trả về bản sau khi sửa. */
    Model.findOneAndUpdate = async (filter, { $set = {}, $inc = {}, ...rest }, { upsert = false } = {}) => {
        if (Object.keys(rest).length) throw new D1Error(`Unsupported update ${Object.keys(rest).join(', ')}`);
        const sets = [...Object.keys($set).map((column) => `${quote(column)} = ?`), ...Object.keys($inc).map((column) => `${quote(column)} = COALESCE(${quote(column)}, 0) + ?`)];
        const params = Object.entries({ ...$set, ...$inc }).map(([column, value]) => encode(schema, column, value));
        const sql = `UPDATE ${table} SET ${sets.join(', ')} WHERE rowid = (SELECT rowid FROM ${table} WHERE ${toWhere(schema, filter, params)} LIMIT 1) RETURNING *`;
        const [{ rows }] = await d1Batch([{ sql, params }]);
        if (rows.length) return withSave(Base.hydrate(decodeRow(schema, rows[0])));
        if (!upsert) return null;
        const equals = Object.entries(filter).filter(([key, value]) => !key.startsWith('$') && !isOperators(value));
        return Model.create({ ...Object.fromEntries(equals), ...$set, ...$inc });
    };

    return Object.assign(Model, schema.statics);
}
