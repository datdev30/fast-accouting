const TIMEOUT_MS = 20_000;

/** Lỗi từ D1; trùng mã mang code 11000 như MongoDB để các route xử lý giống nhau. */
export class D1Error extends Error {
    constructor(message, options) {
        super(message, options);
        this.name = 'D1Error';
        if (/UNIQUE constraint failed/.test(message)) this.code = 11000;
    }
}

export function assertD1Config() {
    if (!process.env.D1_GATEWAY_URL || !process.env.D1_GATEWAY_SECRET) {
        throw new Error('D1_GATEWAY_URL or D1_GATEWAY_SECRET is not set');
    }
}

/**
 * Chạy các câu lệnh [{ sql, params }] trong một transaction, trả về [{ rows, changes }].
 * Không tự gửi lại khi mất kết nối, vì lệnh ghi có thể đã được thực hiện.
 */
export async function d1Batch(statements) {
    assertD1Config();
    let response;
    let body;
    try {
        response = await fetch(new URL('/batch', process.env.D1_GATEWAY_URL), {
            method: 'POST',
            headers: { Authorization: `Bearer ${process.env.D1_GATEWAY_SECRET}`, 'Content-Type': 'application/json' },
            body: JSON.stringify(statements),
            signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        body = await response.json();
    } catch (cause) {
        throw new D1Error('D1 gateway is unreachable', { cause });
    }
    if (!response.ok) throw new D1Error(`D1 gateway ${response.status}: ${body?.error}`);
    return body;
}
