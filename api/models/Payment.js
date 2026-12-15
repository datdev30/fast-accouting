import mongoose from 'mongoose';

const lineSchema = new mongoose.Schema({
    transaction_id: { type: String, required: true },
    content: { type: String, default: '' },
    transaction_date: Date,
    rate: Number,
    months: Number,
    months_since: Number,
    since: { type: Date, default: null },
    interest_carried: Number,
    principal_before: Number,
    interest_before: Number,
    interest_paid: Number,
    principal_paid: Number,
    principal_after: Number,
    interest_after: Number,
    closed: Boolean
}, { _id: false });

/** Nhật ký một lần khách trả một phần nợ, kèm nguyên bảng phân bổ tại thời điểm ghi. */
const paymentSchema = new mongoose.Schema({
    _id: { type: String, required: true },
    working_year: { type: Number, required: true },
    customer_id: { type: String, required: true },
    amount: { type: Number, required: true },
    payment_date: { type: Date, required: true },
    note: { type: String, default: '' },
    interest_paid: Number,
    principal_paid: Number,
    total_before: Number,
    total_after: Number,
    lines: [lineSchema],
    /** Xếp thứ tự các lần trả cùng ngày */
    order_at: { type: Date, default: Date.now },
    /** Các bảng phân bổ trước đây, lưu lại mỗi khi bị tính lại vì một lần trả trước nó thay đổi */
    revisions: [{
        _id: false,
        interest_paid: Number,
        principal_paid: Number,
        total_before: Number,
        total_after: Number,
        lines: [lineSchema],
        replaced_at: Date,
        replaced_by: String,
        cause: String
    }],
    created_by: { type: String, default: null },
    created_at: { type: Date, default: Date.now },
    /** Lần trả ghi sai được hủy chứ không xóa, để nhật ký luôn đủ vết. */
    voided_at: { type: Date, default: null },
    voided_by: { type: String, default: null },
    /** Mã lần trả cũ mà lần này sửa lại */
    replaces: { type: String, default: null }
}, {
    collection: 'payments',
    timestamps: false
});

paymentSchema.index({ working_year: 1, customer_id: 1 });

const Payment = mongoose.model('Payment', paymentSchema);

export default Payment;
