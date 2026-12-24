import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import gateway from '../../d1-gateway/src/index.js';

/** SQLite trong bộ nhớ có cùng cách gọi với D1 của Cloudflare. */
function createFakeD1() {
    const sqlite = new DatabaseSync(':memory:');
    sqlite.exec(readFileSync(new URL('../../d1-gateway/migrations/0001_init.sql', import.meta.url), 'utf8'));
    const run = ({ sql, params }) => {
        const results = sqlite.prepare(sql).all(...params);
        const changes = /^\s*SELECT/i.test(sql) ? 0 : sqlite.prepare('SELECT changes() AS n').get().n;
        return { results, meta: { changes } };
    };
    return {
        sqlite,
        prepare: (sql) => ({ bind: (...params) => ({ sql, params }) }),
        async batch(statements) {
            sqlite.exec('BEGIN');
            try {
                const results = statements.map(run);
                sqlite.exec('COMMIT');
                return results;
            } catch (error) {
                sqlite.exec('ROLLBACK');
                throw new Error(`D1_ERROR: ${error.message}: SQLITE_CONSTRAINT`);
            }
        },
    };
}

/** Chuyển các lần gọi cổng D1 trong test vào SQLite tại chỗ, qua đúng code của Worker cổng. */
export function useFakeD1() {
    const DB = createFakeD1();
    const secret = 'test-secret-only-for-local-0123456789';
    Object.assign(process.env, { DATA_STORE: 'd1', D1_GATEWAY_URL: 'http://d1-gateway.test', D1_GATEWAY_SECRET: secret });
    globalThis.fetch = (url, init) => gateway.fetch(new Request(url, init), { DB, GATEWAY_SECRET: secret });
    return DB.sqlite;
}
