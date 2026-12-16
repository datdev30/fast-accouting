import test from 'node:test';
import assert from 'node:assert/strict';
import { getApiErrorMessage } from './errorMessage.js';

test('lỗi kiểm tra dữ liệu không kèm tên trường kỹ thuật', () => {
    const details = [{ field: 'body.type', message: 'Vui lòng chọn loại giao dịch và lãi suất' }, { field: 'body.content', message: 'Nội dung giao dịch không được để trống' }];
    const err = { response: { status: 400, data: { error: 'Validation failed', details } } };
    assert.equal(getApiErrorMessage(err), 'Vui lòng chọn loại giao dịch và lãi suất · Nội dung giao dịch không được để trống');
});
