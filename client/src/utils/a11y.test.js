import test from 'node:test';
import assert from 'node:assert/strict';
import { preventBodyScroll, registerOverlay } from './a11y.js';

test('modal chồng nhau đóng theo thứ tự nào cũng mở lại cuộn', () => {
    const classes = new Set();
    globalThis.document = { body: { classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c) } } };

    const outer = preventBodyScroll();
    const inner = preventBodyScroll();
    outer();
    outer();
    assert.ok(classes.has('scroll-locked'));
    inner();
    assert.ok(!classes.has('scroll-locked'));
});

test('chỉ lớp phủ trên cùng được phép nhận Escape/Tab', () => {
    const modal = registerOverlay();
    assert.equal(modal.isTop(), true);

    const popover = registerOverlay();
    assert.equal(modal.isTop(), false);
    assert.equal(popover.isTop(), true);

    popover.release();
    assert.equal(modal.isTop(), true);
    modal.release();
});
