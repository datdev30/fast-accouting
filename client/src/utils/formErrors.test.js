import test from 'node:test';
import assert from 'node:assert/strict';
import { describeInvalidFields } from './formErrors.js';

test('gộp các ô bỏ trống vào một thông báo', () => {
    const fields = ['Khách hàng', 'Nội dung'].map((label) => ({ label, validity: { valueMissing: true } }));
    assert.deepEqual(describeInvalidFields(fields), { title: 'Thiếu thông tin', message: 'Vui lòng nhập: Khách hàng, Nội dung' });
});

test('ô có giá trị nhưng sai', () => {
    const date = { label: 'Ngày', validity: { customError: true }, validationMessage: 'Ngày không hợp lệ (dd/mm/yyyy)' };
    const rate = { label: 'Lãi tháng', validity: { rangeOverflow: true }, min: '0', max: '100' };
    assert.deepEqual(describeInvalidFields([date, rate]), {
        title: 'Thông tin chưa đúng',
        message: 'Ngày: Ngày không hợp lệ (dd/mm/yyyy). Lãi tháng phải từ 0 đến 100',
    });
});
