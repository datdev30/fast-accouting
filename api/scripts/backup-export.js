import 'dotenv/config';
import fs from 'fs/promises';
import path from 'path';
import mongoose from 'mongoose';
import { EJSON } from 'bson';

import { BACKUP_COLLECTIONS } from '../db/models.js';
import { isFirestore } from '../db/dataStore.js';

function getArg(name, fallback = null) {
  const idx = process.argv.indexOf(name);
  if (idx === -1) return fallback;
  return process.argv[idx + 1] ?? fallback;
}

function hasFlag(name) {
  return process.argv.includes(name);
}

function formatTimestampForPath(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return [
    date.getFullYear(),
    pad(date.getMonth() + 1),
    pad(date.getDate()),
    '_',
    pad(date.getHours()),
    pad(date.getMinutes()),
    pad(date.getSeconds()),
  ].join('');
}

async function ensureDir(dirPath) {
  await fs.mkdir(dirPath, { recursive: true });
}

async function writeJsonEjson(filePath, value) {
  const json = EJSON.stringify(value, { relaxed: false, indent: 2 });
  await fs.writeFile(filePath, json, 'utf8');
}

async function exportCollection({ name, model, outDir }) {
  const docs = await model.find().lean();
  await writeJsonEjson(path.join(outDir, `${name}.ejson.json`), docs);
  return docs.length;
}

async function main() {
  const mongoUri = process.env.MONGODB_URI;
  if (!mongoUri) {
    console.error('Missing MONGODB_URI in environment.');
    process.exit(1);
  }

  if (isFirestore()) {
    console.error('Lệnh này chỉ dùng với MongoDB, hiện DATA_STORE=firestore.');
    process.exit(1);
  }

  const outArg = getArg('--out');
  const rootOut = outArg
    ? path.resolve(outArg)
    : path.resolve(process.cwd(), 'backups', formatTimestampForPath());

  await ensureDir(rootOut);

  console.log(`Backup export -> ${rootOut}`);

  await mongoose.connect(mongoUri);

  const startedAt = new Date();
  const counts = {};

  for (const [name, getModel] of Object.entries(BACKUP_COLLECTIONS)) {
    counts[name] = await exportCollection({ name, model: getModel(), outDir: rootOut });
  }

  const meta = {
    app: 'FastAccounting',
    format: 'ejson-array',
    created_at: new Date().toISOString(),
    mongodb_uri_hint: mongoUri.replace(/:\/\/.*@/, '://***@'),
    counts,
    node: process.version,
  };

  await writeJsonEjson(path.join(rootOut, 'backup.meta.ejson.json'), meta);

  const finishedAt = new Date();
  console.log('Done.');
  console.log(`Duration: ${Math.round((finishedAt - startedAt) / 1000)}s`);
  for (const [name, count] of Object.entries(counts)) console.log(`${name}: ${count}`);

  await mongoose.disconnect();

  if (hasFlag('--print-path-only')) {
    console.log(rootOut);
  }
}

main().catch(async (err) => {
  console.error('Backup export failed:', err);
  try {
    await mongoose.disconnect();
  } catch {
    // ignore
  }
  process.exit(1);
});
