import test from 'node:test';
import assert from 'node:assert/strict';
import { asSettled, interestMonths } from './txBalance.js';

const paid = (prepaid, steps) => ({
    status: 'PAID',
    balance: { principal: 5100000, interest: 1148000, total: 6248000, months: 15, prepaid, steps },
});

test('asSettled hiện phần trả lúc tất toán của khoản đã trả trước', () => {
    const tx = asSettled(paid({ principal: 0, interest: 383000, total: 383000 }, [{ months: 3.5 }, {}, { months: 1.5 }, {}, { months: 10 }]));
    assert.equal(tx.balance.total, 5865000);
    assert.equal(tx.balance.interest, 765000);
    assert.equal(interestMonths(tx), 10);
});

test('asSettled giữ nguyên khoản trả hết qua các lần trả một phần', () => {
    const tx = paid({ principal: 5100000, interest: 1148000, total: 6248000 }, []);
    assert.equal(asSettled(tx), tx);
});
