import test from 'node:test';
import assert from 'node:assert/strict';
import { imageScale } from './nodeToImage.js';

test('phiếu ngắn giữ độ nét gấp đôi, phiếu dài không vượt giới hạn canvas', () => {
    assert.equal(imageScale(794, 1123), 2);
    for (const height of [8_000, 30_000, 90_000]) {
        const scale = imageScale(794, height);
        assert.ok(scale > 0 && scale < 2);
        assert.ok(height * scale <= 32_000);
        assert.ok(794 * scale * height * scale <= 16_700_001);
    }
});
