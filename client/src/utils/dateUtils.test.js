import test from 'node:test';
import assert from 'node:assert/strict';
import { isValidDate, maskDate, todayYmd } from './dateUtils.js';

const type = (keys) => [...keys].reduce((text, key) => maskDate(text + key, text), '');

test('gõ số tự thêm dấu /', () => {
    assert.equal(type('15'), '15/');
    assert.equal(type('15122026'), '15/12/2026');
    assert.equal(type('15/12/2026'), '15/12/2026');
    assert.equal(type('5/3/2026'), '05/03/2026');
    assert.equal(type('151220269'), '15/12/2026');
});

test('xóa lùi qua được dấu /', () => {
    assert.equal(maskDate('15', '15/'), '15');
    assert.equal(maskDate('15/12', '15/12/'), '15/12');
    assert.equal(maskDate('', '1'), '');
});

test('dán cả ngày, sửa số ở giữa', () => {
    assert.equal(maskDate('5/3/2026', ''), '05/03/2026');
    assert.equal(maskDate('5-3-2026', '16/12/2026'), '05/03/2026');
    assert.equal(maskDate('1/12/2026', '15/12/2026'), '11/22/026');
});

test('từ chối ngày sai', () => {
    assert.equal(isValidDate('29/02/2024'), true);
    for (const bad of ['31/02/2026', '15/13/2026', '15/12/0226', '15/12/20']) assert.equal(isValidDate(bad), false);
});

test('hôm nay tính theo giờ Việt Nam', () => {
    assert.equal(todayYmd(new Date('2026-12-14T17:30:00Z')), '2026-12-15');
    assert.equal(todayYmd(new Date('2026-12-15T16:30:00Z')), '2026-12-15');
});
