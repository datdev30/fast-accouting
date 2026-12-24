/**
 * Resolve models for current DATA_STORE (mongo mongoose | firestore | d1 adapters).
 */
import { getDataStore } from './dataStore.js';
import { createD1Model } from './d1ModelFactory.js';
import { createFsModel } from './fsModelFactory.js';
import { hashPassword, hashPin } from '../utils/userAuth.js';
import { activeNotificationFilter } from '../models/SystemNotification.js';

import MongoCustomer from '../models/Customer.js';
import MongoTransaction from '../models/Transaction.js';
import MongoUser from '../models/User.js';
import MongoInterestConfig from '../models/InterestConfig.js';
import MongoLock from '../models/Lock.js';
import MongoPayment from '../models/Payment.js';
import MongoCounter from '../models/Counter.js';
import MongoBankAccountConfig from '../models/BankAccountConfig.js';
import MongoDriveOAuthConfig from '../models/DriveOAuthConfig.js';
import MongoSystemNotification from '../models/SystemNotification.js';
import MongoAppSettings from '../models/AppSettings.js';

const fsModels = {
    customers: createFsModel('customers', { idKeys: ['_id', 'id'] }),
    transactions: createFsModel('transactions', { idKeys: ['_id', 'id'] }),
    payments: createFsModel('payments', { idKeys: ['_id'] }),
    users: createFsModel('users', { idKeys: ['_id', 'username'] }),
    interest_configs: createFsModel('interest_configs', { idKeys: ['_id', 'code'] }),
    counters: createFsModel('counters', { idKeys: ['_id', 'code'] }),
    bank_account_config: createFsModel('bank_account_config', { idKeys: ['_id'] }),
    drive_oauth_config: createFsModel('drive_oauth_config', { idKeys: ['_id'] }),
    system_notifications: createFsModel('system_notifications', { idKeys: ['_id'] }),
    app_settings: createFsModel('app_settings', { idKeys: ['_id'] }),
};

fsModels.users.hashPassword = hashPassword;
fsModels.users.hashPin = hashPin;
fsModels.system_notifications.activeFilter = activeNotificationFilter;

/** Hàm lấy model của một bảng theo DATA_STORE đang chọn. */
function modelGetter(MongoModel, fsModel) {
    const models = { mongo: MongoModel, firestore: fsModel, d1: createD1Model(MongoModel) };
    return () => models[getDataStore()];
}

export const getCustomerModel = modelGetter(MongoCustomer, fsModels.customers);
export const getTransactionModel = modelGetter(MongoTransaction, fsModels.transactions);
export const getPaymentModel = modelGetter(MongoPayment, fsModels.payments);
export const getUserModel = modelGetter(MongoUser, fsModels.users);
export const getInterestConfigModel = modelGetter(MongoInterestConfig, fsModels.interest_configs);
export const getCounterModel = modelGetter(MongoCounter, fsModels.counters);
export const getBankAccountConfigModel = modelGetter(MongoBankAccountConfig, fsModels.bank_account_config);
export const getDriveOAuthConfigModel = modelGetter(MongoDriveOAuthConfig, fsModels.drive_oauth_config);
export const getSystemNotificationModel = modelGetter(MongoSystemNotification, fsModels.system_notifications);
export const getAppSettingsModel = modelGetter(MongoAppSettings, fsModels.app_settings);
/** Không dùng với Firestore, nơi khóa được giữ bằng transaction. */
export const getLockModel = modelGetter(MongoLock);

/** Các bảng có trong bản sao lưu. Token Google Drive là khóa bí mật nên không đưa vào file. */
export const BACKUP_COLLECTIONS = {
    customers: getCustomerModel,
    transactions: getTransactionModel,
    payments: getPaymentModel,
    interest_configs: getInterestConfigModel,
    bank_account_config: getBankAccountConfigModel,
    system_notifications: getSystemNotificationModel,
    app_settings: getAppSettingsModel,
    users: getUserModel,
    counters: getCounterModel
};
