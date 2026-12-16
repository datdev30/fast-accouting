import express from 'express';
import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';
import { getAppSettingsModel } from '../db/models.js';
import { authMiddleware, requireAdmin } from '../middleware/auth.js';
import { vnDay } from '../utils/interest.js';
import logger from '../utils/logger.js';

const router = express.Router();

async function resolveAppInfoPath() {
    const __filename = fileURLToPath(import.meta.url);
    const __dirname = path.dirname(__filename);

    // Expected repo layout:
    // repoRoot/
    //   app_info.json
    //   api/routes/info.js
    const repoRoot = path.resolve(__dirname, '..', '..');

    const candidates = [
        path.resolve(repoRoot, 'app_info.json'),
        // Fallbacks for different runtime cwd behaviors
        path.resolve(process.cwd(), 'app_info.json'),
        path.resolve(process.cwd(), '..', 'app_info.json')
    ];

    for (const candidate of candidates) {
        try {
            await fs.access(candidate);
            return candidate;
        } catch {
            // try next
        }
    }

    // Default to the most likely path (useful for better error messages)
    return candidates[0];
}

/** Trả thông tin đã lưu trong database; chưa lưu lần nào thì lấy từ app_info.json. */
router.get('/', async (req, res, next) => {
    try {
        const settings = await getAppSettingsModel().findById('default').lean();
        if (settings?.app_info) return res.json(settings.app_info);
    } catch (error) {
        return next(error);
    }

    try {
        const infoPath = await resolveAppInfoPath();
        const raw = await fs.readFile(infoPath, 'utf-8');
        const info = JSON.parse(raw);
        res.json(info);
    } catch (error) {
        // Return default info if file not found (not an error)
        logger.debug('App info file not found, using defaults', { path: await resolveAppInfoPath() });
        res.json({
            name: 'FastAccounting',
            version: null,
            description: 'Financial Management System',
            updated_at: vnDay().toISOString().slice(0, 10),
            author: 'Anonymous',
            summary: []
        });
    }
});

/** Lưu vào database vì máy chủ Vercel không cho ghi file. */
router.put('/', authMiddleware, requireAdmin, async (req, res, next) => {
    try {
        const { name, version, description, updated_at, author, summary } = req.body;

        const newInfo = {
            name: name || 'FastAccounting',
            version: version || '1.0.0',
            description: description || '',
            updated_at: updated_at || vnDay().toISOString().slice(0, 10),
            author: author || '',
            summary: Array.isArray(summary) ? summary : []
        };

        await getAppSettingsModel().findOneAndUpdate(
            { _id: 'default' },
            { $set: { app_info: newInfo } },
            { upsert: true, new: true, setDefaultsOnInsert: true }
        );

        logger.info('App info updated', { version: newInfo.version });

        res.json(newInfo);
    } catch (error) {
        next(error);
    }
});

export default router;
