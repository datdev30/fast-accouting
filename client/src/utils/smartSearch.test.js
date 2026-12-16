import test from 'node:test';
import assert from 'node:assert/strict';
import { isSameName, smartSearch } from './smartSearch.js';

const people = [
    { name: 'Cô Thúy' },
    { name: 'Anh Thuỷ - Ngọc', contact: '0912 345 678, thôn 2' },
    { name: 'Chú Ngọc - Nhung' },
    { name: 'Chú Nhân', contact: "Nâm N'Jang" },
    { name: 'Dượng Đình (Bác Lợi)' },
    { name: 'Chị Lý' },
];
const find = (query) => smartSearch(people, query, (p) => [p.name, p.contact]).map((p) => p.name);

test('không phụ thuộc cách đặt dấu; đúng dấu đứng trước', () => {
    assert.deepEqual(find('thủy'), ['Anh Thuỷ - Ngọc', 'Cô Thúy']);
    assert.deepEqual(find('thuỷ'.normalize('NFD')), ['Anh Thuỷ - Ngọc', 'Cô Thúy']);
    assert.deepEqual(find('THUY').sort(), ['Anh Thuỷ - Ngọc', 'Cô Thúy'].sort());
});

test('không dấu, đ và y', () => {
    assert.deepEqual(find('dinh'), ['Dượng Đình (Bác Lợi)']);
    assert.deepEqual(find('lí'), ['Chị Lý']);
});

test('nhiều từ, đảo thứ tự và gõ dở', () => {
    assert.deepEqual(find('ngoc thuy'), ['Anh Thuỷ - Ngọc']);
    assert.deepEqual(find('chu ngo'), ['Chú Ngọc - Nhung']);
});

test('số điện thoại viết liền hoặc rời, địa chỉ', () => {
    assert.deepEqual(find('0912345'), ['Anh Thuỷ - Ngọc']);
    assert.deepEqual(find('345.678'), ['Anh Thuỷ - Ngọc']);
    assert.deepEqual(find('jang'), ['Chú Nhân']);
});

test('chữ cái đầu chỉ dùng khi không có kết quả khác', () => {
    assert.deepEqual(find('cnn'), ['Chú Ngọc - Nhung']);
    assert.deepEqual(find('xyz'), []);
});

test('ô trống trả về tất cả, giữ thứ tự', () => {
    assert.equal(find('  ').length, people.length);
    assert.deepEqual(smartSearch(undefined, 'a', () => []), []);
});

test('so trùng tên vẫn phân biệt dấu', () => {
    assert.ok(isSameName(' anh thủy -  ngọc', 'Anh Thuỷ - Ngọc'));
    assert.ok(!isSameName('Cô Thúy', 'Cô Thủy'));
});
