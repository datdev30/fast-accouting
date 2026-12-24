/**
 * Data store selector: mongo (default) | firestore | d1
 * Set DATA_STORE=firestore to use Cloud Firestore via Admin SDK.
 * Set DATA_STORE=d1 to use Cloudflare D1 via d1-gateway (D1_GATEWAY_URL, D1_GATEWAY_SECRET).
 */
import logger from '../utils/logger.js';

let initialized = false;
let store = 'mongo';

export function getDataStore() {
    const raw = String(process.env.DATA_STORE || 'mongo').trim().toLowerCase();
    store = ['firestore', 'd1'].includes(raw) ? raw : 'mongo';
    return store;
}

export function isFirestore() {
    return getDataStore() === 'firestore';
}

export async function initDataStore() {
    if (initialized) return getDataStore();
    const mode = getDataStore();
    if (mode === 'firestore') {
        const { initFirestore } = await import('./firestore.js');
        await initFirestore();
        logger.info('Data store: Firestore');
    } else if (mode === 'd1') {
        const { assertD1Config } = await import('./d1Client.js');
        assertD1Config();
        logger.info('Data store: Cloudflare D1');
    } else {
        logger.info('Data store: MongoDB');
    }
    initialized = true;
    return mode;
}
