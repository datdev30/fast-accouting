/**
 * Chuyển dữ liệu từ Cloudflare D1 về MongoDB, dùng khi phải quay lại sau khi đã ghi dữ liệu mới trên D1.
 * Ghi vào một database MongoDB mới, không đụng tới database cũ. Chỉ đọc D1.
 *   npm run migrate:mongo                          xem số liệu trên D1, không ghi gì
 *   npm run migrate:mongo -- --apply --db <tên>    ghi vào database mới <tên> rồi đối chiếu
 * Cần D1_GATEWAY_URL và D1_GATEWAY_SECRET; khi --apply cần thêm MONGODB_URI.
 */
import 'dotenv/config';
import mongoose from 'mongoose';
import { assertD1Config } from '../db/d1Client.js';
import { changedTables, copyToMongo, printTotals, readTables, stopOn, verifyCopy } from '../db/migrateToD1.js';

async function main() {
    const apply = process.argv.includes('--apply');
    const dbName = process.argv.includes('--db') ? process.argv[process.argv.indexOf('--db') + 1] : null;
    assertD1Config();
    if (apply && !process.env.MONGODB_URI) throw new Error('Thiếu MONGODB_URI');
    if (apply && !/^[\w-]{1,38}$/.test(dbName ?? '')) throw new Error('Thiếu tên database mới, ví dụ --db fastaccounting_2');

    process.env.DATA_STORE = 'd1';
    console.log(`Đọc D1 qua ${new URL(process.env.D1_GATEWAY_URL).host}`);
    const source = await readTables();
    printTotals(source);
    if (!source.users.length) throw new Error('D1 không có người dùng nào, kiểm tra lại D1_GATEWAY_URL');
    if (!apply) {
        console.log('Chưa ghi gì vào MongoDB. Thêm --apply --db <tên database mới> để chuyển.');
        return;
    }

    process.env.DATA_STORE = 'mongo';
    await mongoose.connect(process.env.MONGODB_URI, { dbName, autoIndex: false, autoCreate: false });
    console.log(`Ghi vào MongoDB: ${mongoose.connection.host}/${mongoose.connection.name}...`);
    await copyToMongo(source);
    const problems = await verifyCopy(source);
    process.env.DATA_STORE = 'd1';
    const changed = changedTables(source, await readTables()).map((name) => `${name}: có thay đổi trên D1 trong lúc chuyển`);
    stopOn([...problems, ...changed], `KHÔNG ĐẠT. Đừng dùng database "${dbName}", chuyển lại vào một tên khác.`);
    console.log(`ĐẠT: MongoDB "${dbName}" khớp D1 ở mọi trường và công nợ từng khách.`);
}

main()
    .catch((error) => {
        console.error(`Lỗi: ${error.message}`);
        process.exitCode = 1;
    })
    .finally(() => mongoose.disconnect());
