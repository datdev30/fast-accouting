import mongoose from 'mongoose';

/** Khóa ghi dùng chung giữa các máy chủ; _id là tên khóa nên mỗi khóa chỉ có một người giữ. */
const lockSchema = new mongoose.Schema({
    _id: { type: String, required: true },
    owner: { type: String, required: true },
    expires_at: { type: Date, required: true }
}, {
    collection: 'locks',
    timestamps: false
});

const Lock = mongoose.model('Lock', lockSchema);

export default Lock;
