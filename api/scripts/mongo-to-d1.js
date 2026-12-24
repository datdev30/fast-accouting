/**
 * Chuyển dữ liệu từ MongoDB sang Cloudflare D1. Chỉ đọc MongoDB, không sửa gì ở đó.
 *   npm run migrate:d1               chuyển thử trong bộ nhớ và báo lỗi, không ghi vào D1
 *   npm run migrate:d1 -- --apply    ghi vào D1 (phải đang trống) rồi đối chiếu
 * Cần MONGODB_URI; khi --apply cần thêm D1_GATEWAY_URL và D1_GATEWAY_SECRET.
 */
import 'dotenv/config';
import mongoose from 'mongoose';
import { assertD1Config } from '../db/d1Client.js';
import { changedTables, copyToD1, MIGRATE_COLLECTIONS, printTotals, readTables, rehearse, stopOn, verifyCopy } from '../db/migrateToD1.js';

async function main() {
    const apply = process.argv.includes('--apply');
    if (!process.env.MONGODB_URI) throw new Error('Thiếu MONGODB_URI');
    if (apply) assertD1Config();

    process.env.DATA_STORE = 'mongo';
    // Tắt tự tạo bảng và index để không ghi gì vào MongoDB
    await mongoose.connect(process.env.MONGODB_URI, { autoIndex: false, autoCreate: false });
    console.log(`Đọc MongoDB: ${mongoose.connection.host}/${mongoose.connection.name}`);
    const source = await readTables();
    printTotals(source);

    const names = (await mongoose.connection.db.listCollections({}, { nameOnly: true }).toArray()).map(({ name }) => name);
    const skipped = names.filter((name) => !MIGRATE_COLLECTIONS[name] && name !== 'locks' && !name.startsWith('system.'));
    if (skipped.length) console.log(`Bảng không chuyển vì API không dùng: ${skipped.join(', ')}`);
    if (!source.users.length) throw new Error('MongoDB không có người dùng nào, kiểm tra lại MONGODB_URI');

    console.log('Chuyển thử trong bộ nhớ...');
    stopOn(await rehearse(source), 'Chưa ghi gì vào D1. Sửa các lỗi trên rồi chạy lại.');
    console.log('Chuyển thử đạt: mọi trường và công nợ từng khách đều khớp.');
    if (!apply) {
        console.log('Chưa ghi gì vào D1. Thêm --apply để chuyển.');
        return;
    }

    console.log(`Ghi vào D1 qua ${new URL(process.env.D1_GATEWAY_URL).host}...`);
    process.env.DATA_STORE = 'd1';
    await copyToD1(source);
    const problems = await verifyCopy(source);
    process.env.DATA_STORE = 'mongo';
    const changed = changedTables(source, await readTables()).map((name) => `${name}: có thay đổi trên MongoDB trong lúc chuyển`);
    stopOn([...problems, ...changed], 'KHÔNG ĐẠT. D1 đã có dữ liệu nhưng không dùng được, giữ nguyên DATA_STORE và chuyển lại vào database trống.');
    console.log('ĐẠT: D1 khớp MongoDB ở mọi trường và công nợ từng khách.');
}

main()
    .catch((error) => {
        console.error(`Lỗi: ${error.message}`);
        process.exitCode = 1;
    })
    .finally(() => mongoose.disconnect());
