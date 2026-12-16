import test from 'node:test';
import assert from 'node:assert/strict';
import { saveReport, restoreReports, clearReports } from './reportCache.js';

const store = new Map();
globalThis.localStorage = {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => store.set(k, v),
    removeItem: (k) => store.delete(k),
};
const restored = () => {
    const out = [];
    restoreReports((...args) => out.push(args));
    return out;
};

test('lưu rồi nạp lại, đăng xuất thì không còn', () => {
    store.set('token', 't');
    saveReport('debt-report', [{ total_debt: 5 }], 123);
    assert.deepEqual(restored(), [['debt-report', [{ total_debt: 5 }], 123]]);
    clearReports();
    assert.deepEqual(restored(), []);
});

test('không có token thì không lưu và không nạp', () => {
    store.set('token', 't');
    saveReport('debt-report', [1], 1);
    store.delete('token');
    assert.deepEqual(restored(), []);
    saveReport('debt-report', [1], 1);
    assert.equal(store.size, 0);
});

test('dữ liệu hỏng thì bỏ', () => {
    store.set('token', 't');
    store.set('report-cache:debt-report', '{hỏng');
    assert.deepEqual(restored(), []);
    assert.equal(store.has('report-cache:debt-report'), false);
});
