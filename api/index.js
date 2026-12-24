import express from 'express';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import cors from 'cors';
import connectDB from './config/db.js';
import { errorHandler } from './utils/errors.js';
import { apiRateLimiter, authRateLimiter } from './middleware/rateLimiter.js';
import { auditCollection, auditLog } from './middleware/auditLog.js';
import { blockWrites } from './middleware/readOnly.js';
import logger from './utils/logger.js';

// Import routes
import authRoutes from './routes/auth.js';
import customerRoutes from './routes/customers.js';
import transactionRoutes from './routes/transactions.js';
import paymentRoutes from './routes/payments.js';
import interestRoutes from './routes/interest.js';
import reportRoutes from './routes/reports.js';
import userRoutes from './routes/users.js';
import infoRoutes from './routes/info.js';
import backupRoutes from './routes/backup.js';
import bankAccountConfigRoutes from './routes/bankAccountConfig.js';
import systemNotificationRoutes from './routes/systemNotifications.js';
import driveOAuthRoutes from './routes/driveOAuth.js';
import workingYearRoutes from './routes/workingYear.js';
import auditLogRoutes from './routes/auditLogs.js';
import { attachWorkingYear } from './utils/workingYear.js';
import { getDataStore, initDataStore } from './db/dataStore.js';
import { getCustomerModel } from './db/models.js';

// Load environment variables: ưu tiên api/.env (kể cả khi chạy từ thư mục gốc)
const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '.env') });
dotenv.config(); // fallback: .env tại cwd

// Initialize Express app
const app = express();

// Middleware
// CORS: Allow both web app and Android WebView origins
let allowedOrigins = ['*']; // Default: allow all

if (process.env.CORS_ORIGIN) {
    // Support multiple origins separated by comma
    allowedOrigins = process.env.CORS_ORIGIN.split(',').map(o => o.trim()).filter(o => o);
    
    // Always ensure Android WebView origins are included
    const androidOrigins = [
        'https://appassets.androidplatform.net', // Standard Android WebView origin
        'https://localhost', // Capacitor default origin with https scheme
        'http://localhost' // Capacitor default origin with http scheme (if used)
    ];
    
    if (!allowedOrigins.includes('*')) {
        androidOrigins.forEach(origin => {
            if (!allowedOrigins.includes(origin)) {
                allowedOrigins.push(origin);
            }
        });
    }
}

// CORS configuration with preflight support
const corsOptions = {
    origin: function (origin, callback) {
        // Allow requests with no origin (like mobile apps, Postman, or same-origin requests)
        if (!origin) {
            logger.info('CORS: No origin header, allowing request');
            return callback(null, true);
        }
        
        // Allow if wildcard is set
        if (allowedOrigins.includes('*')) {
            logger.info('CORS: Wildcard enabled, allowing origin', { origin });
            return callback(null, true);
        }
        
        // Check if origin is in allowed list
        if (allowedOrigins.includes(origin)) {
            logger.info('CORS: Origin allowed', { origin, allowed: allowedOrigins });
            callback(null, true);
        } else {
            logger.warn('CORS blocked origin', { origin, allowed: allowedOrigins });
            callback(new Error('Not allowed by CORS'));
        }
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'Accept', 'Origin'],
    exposedHeaders: ['Content-Disposition'],
    preflightContinue: false,
    optionsSuccessStatus: 200
};

// Apply CORS middleware (must be before routes)
app.use(cors(corsOptions));

// Explicit OPTIONS handler for all routes (preflight requests)
// This ensures preflight requests are handled correctly
app.options('*', cors(corsOptions), (req, res) => {
    logger.info('CORS: Handling OPTIONS preflight request', { 
        origin: req.headers.origin,
        method: req.method,
        path: req.path
    });
    res.status(200).end();
});

app.use(auditLog);
app.use(blockWrites);
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Connect to MongoDB
// (serverless) DB connection is established lazily per request

// Health check route
app.get('/', (req, res) => {
    res.json({
        message: 'FastAccounting API',
        version: '1.0.0',
        status: 'running',
        data_store: getDataStore()
    });
});

// Rate limiting - DISABLED for internal system
// Uncomment below lines if you want to enable rate limiting
// app.use('/api/auth', authRateLimiter);
// app.use('/api', apiRateLimiter);

// Ensure DB connection for requests that need it (skip CORS preflight)
app.use(async (req, res, next) => {
    // Skip DB connection for OPTIONS requests (preflight)
    if (req.method === 'OPTIONS') {
        return res.status(200).end();
    }

    try {
        await initDataStore();
        if (getDataStore() === 'mongo') {
            await connectDB();
        }
        return next();
    } catch (err) {
        logger.error('Database connection failed', { error: err.message, stack: err.stack, store: getDataStore() });
        return res.status(500).json({
            error: 'Database connection failed',
            code: 'DATABASE_ERROR'
        });
    }
});

// Gắn năm làm việc hiện tại (bỏ qua /auth — login không cần)
app.use('/api', (req, res, next) => {
    if (req.path.startsWith('/auth')) {
        return next();
    }
    return attachWorkingYear(req, res, next);
});

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/customers', customerRoutes);
app.use('/api/transactions', transactionRoutes);
app.use('/api/payments', paymentRoutes);
app.use('/api/interest-configs', interestRoutes);
app.use('/api/reports', reportRoutes);
app.use('/api/users', userRoutes);
app.use('/api/info', infoRoutes);
app.use('/api/backup', backupRoutes);
app.use('/api/bank-account-config', bankAccountConfigRoutes);
app.use('/api/system-notifications', systemNotificationRoutes);
app.use('/api/drive-oauth', driveOAuthRoutes);
app.use('/api/working-year', workingYearRoutes);
app.use('/api/audit-logs', auditLogRoutes);

// 404 handler
app.use((req, res) => {
    res.status(404).json({ 
        error: 'Route not found',
        code: 'NOT_FOUND'
    });
});

// Error handling middleware (must be last)
app.use(errorHandler);

// Start server (only if not in Vercel)
const PORT = process.env.PORT || 3000;

/** In ra nơi lưu dữ liệu chính, nơi lưu nhật ký và tình trạng kết nối khi chạy ở máy. */
async function reportConnections() {
    const store = getDataStore();
    const names = { d1: 'Cloudflare D1', mongo: 'MongoDB', firestore: 'Firestore' };
    try {
        await initDataStore();
        if (store === 'mongo') await connectDB();
        const { length: customers } = await getCustomerModel().find().lean();
        const host = store === 'd1' ? ` (${new URL(process.env.D1_GATEWAY_URL).host})` : '';
        console.log(`[OK] Data store: ${names[store]}${host}, ${customers} customers`);
    } catch (error) {
        console.error(`[ERROR] Data store: ${names[store]} - ${error.message}`);
    }
    try {
        await auditCollection();
        console.log('[OK] Audit log: MongoDB');
    } catch (error) {
        console.error(`[ERROR] Audit log: MongoDB - ${error.message}`);
    }
}

if (process.env.NODE_ENV !== 'production') {
    app.listen(PORT, () => {
        logger.info('Server started', { port: PORT, env: process.env.NODE_ENV });
        console.log(`🚀 Server running on port ${PORT}`);
        console.log(`📍 http://localhost:${PORT}`);
        reportConnections();
    });
}

// Export for Vercel serverless
export default app;
