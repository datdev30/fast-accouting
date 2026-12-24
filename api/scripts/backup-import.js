import 'dotenv/config';
import fs from 'fs/promises';
import path from 'path';
import mongoose from 'mongoose';
import { EJSON } from 'bson';

import { BACKUP_COLLECTIONS } from '../db/models.js';
import connectDB from '../config/db.js';
import { getDataStore, initDataStore, isFirestore } from '../db/dataStore.js';
import { restoreTogether } from '../db/writeTogether.js';
import { acquireMoneyLock, releaseMoneyLock } from '../middleware/moneyLock.js';
import { planRestore, restoreMismatches } from '../utils/restore.js';

function getArg(name, fallback = null) {
  const idx = process.argv.indexOf(name);
  if (idx === -1) return fallback;
  return process.argv[idx + 1] ?? fallback;
}

function hasFlag(name) {
  return process.argv.includes(name);
}

/** Đọc một bảng trong thư mục sao lưu; trả về null nếu bản sao lưu cũ không có bảng này. */
async function readCollection(backupDir, name) {
  const filePath = path.join(backupDir, `${name}.ejson.json`);
  let raw;
  try {
    raw = await fs.readFile(filePath, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return null;
    throw err;
  }
  const docs = EJSON.parse(raw, { relaxed: true });
  if (!Array.isArray(docs) || docs.some((doc) => doc?._id == null)) throw new Error(`File không hợp lệ: ${filePath}`);
  return docs;
}

async function main() {
  const backupDirArg = getArg('--dir');
  if (!backupDirArg) {
    console.error('Usage: node scripts/backup-import.js --dir <backupDir> [--drop] [--force]');
    process.exit(1);
  }

  const backupDir = path.resolve(backupDirArg);
  const drop = hasFlag('--drop');
  const force = hasFlag('--force');

  if (drop && !force) {
    console.error('Refusing to run with --drop without --force.');
    console.error('This would DELETE existing collections before restore.');
    process.exit(1);
  }

  if (isFirestore()) {
    console.error('Lệnh này chưa hỗ trợ DATA_STORE=firestore.');
    process.exit(1);
  }

  // Đọc và kiểm tra hết các file trước khi kết nối hay ghi gì
  const files = {};
  for (const name of Object.keys(BACKUP_COLLECTIONS)) {
    // Bản sao lưu cũ chưa có lần trả tiền: coi như rỗng để --drop không để lại lần trả lạc chủ
    const docs = await readCollection(backupDir, name) ?? (name === 'payments' ? [] : null);
    if (docs) files[name] = docs;
    else console.log(`${name}: không có trong bản sao lưu, giữ nguyên dữ liệu đang có`);
  }
  for (const name of ['customers', 'transactions', 'users']) {
    if (!files[name]) throw new Error(`Thiếu file ${name}.ejson.json trong ${backupDir}`);
  }
  if (drop && !files.users.length) throw new Error('Bản sao lưu không có người dùng nào, dùng --drop sẽ không đăng nhập được nữa');

  await initDataStore();
  if (getDataStore() === 'mongo') await connectDB();

  console.log(`Backup import <- ${backupDir}`);
  if (drop) {
    console.log('Mode: DROP + RESTORE (dangerous)');
  } else {
    console.log('Mode: UPSERT (safe)');
  }

  console.log(`Data store: ${getDataStore()}`);

  const lock = await acquireMoneyLock();
  try {
    await restore(files, drop, lock);
  } finally {
    await releaseMoneyLock(lock);
  }
  console.log('Done.');

  await mongoose.disconnect();
}

/** Kiểm tra xung đột với dữ liệu đang có rồi mới ghi. */
async function restore(files, drop, lock) {
  const existing = {};
  const plans = {};
  for (const [name, docs] of Object.entries(files)) {
    existing[name] = drop ? [] : await BACKUP_COLLECTIONS[name]().find().lean();
    plans[name] = planRestore(name, docs, existing[name]);
  }
  const conflicts = Object.values(plans).flatMap((plan) => plan.conflicts);
  if (conflicts.length) {
    throw new Error(`Chưa khôi phục gì, các mã sau đang thuộc về bản ghi khác trong hệ thống: ${conflicts.join(', ')}`);
  }

  const mismatches = restoreMismatches(existing, files, plans);
  if (mismatches.length) {
    throw new Error(`Chưa khôi phục gì, nhật ký trả tiền của các khoản sau đã thay đổi sau ngày sao lưu: ${mismatches.join(', ')}. Hãy hủy các lần trả đó trước.`);
  }

  console.log('Đang ghi...');
  await restoreTogether(Object.entries(plans).map(([name, { ops }]) => ({ model: BACKUP_COLLECTIONS[name](), ops })), lock, { drop });
  for (const [name, { added, updated, kept }] of Object.entries(plans)) {
    console.log(`${name}: thêm ${added}, ghi đè ${updated}, giữ nguyên ${kept}`);
  }
}

main().catch(async (err) => {
  console.error('Backup import failed:', err);
  try {
    await mongoose.disconnect();
  } catch {
    // ignore
  }
  process.exit(1);
});
