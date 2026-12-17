import React from 'react';
import { useNavigate } from 'react-router-dom';
import {
    ChevronDown,
    LayoutDashboard,
    Settings,
    Zap,
    Users,
    BarChart3,
    ShieldAlert,
    Image as ImageIcon,
    MousePointerClick,
    CheckCircle2,
    AlertTriangle,
    Lightbulb,
    PlayCircle,
} from 'lucide-react';
import { clsx } from 'clsx';
import Button from '../components/Button';
import { queueTour } from '../utils/tours';

const toc = [
    { id: 'bat-dau', label: 'Bắt đầu', icon: LayoutDashboard, tone: 'bg-blue-50 text-blue-600', tour: 'app' },
    { id: 'dieu-huong', label: 'Điều hướng', icon: MousePointerClick, tone: 'bg-slate-100 text-slate-600', tour: 'app' },
    { id: 'lai-suat', label: 'Lãi suất', icon: Settings, tone: 'bg-emerald-50 text-emerald-600', tour: 'interest' },
    { id: 'giao-dich', label: 'Giao dịch', icon: Zap, tone: 'bg-amber-50 text-amber-600', tour: 'transactions' },
    { id: 'chung-tu', label: 'Ảnh chứng từ', icon: ImageIcon, tone: 'bg-violet-50 text-violet-600' },
    { id: 'khach-hang', label: 'Khách hàng & công nợ', icon: Users, tone: 'bg-blue-50 text-blue-600', tour: 'customers' },
    { id: 'bao-cao', label: 'Tổng quan & báo cáo', icon: BarChart3, tone: 'bg-amber-50 text-amber-600', tour: 'reports' },
    { id: 'phan-quyen', label: 'Phân quyền & PIN', icon: ShieldAlert, tone: 'bg-rose-50 text-rose-600' },
];

/** Một chủ đề hướng dẫn dạng hàng xổ xuống; có tour thì kèm nút xem trực tiếp trên màn hình. */
function Section({ id, children }) {
    const navigate = useNavigate();
    const { label, icon: Icon, tone, tour } = toc.find((t) => t.id === id);
    return (
        <details id={id} className="guide-item group" open={id === toc[0].id}>
            <summary className="guide-item__head">
                <span className={clsx('guide-item__icon', tone)}><Icon size={18} aria-hidden /></span>
                <span className="min-w-0 flex-1">{label}</span>
                <ChevronDown size={18} className="shrink-0 text-slate-400 transition-transform group-open:rotate-180" aria-hidden />
            </summary>
            <div className="guide-item__body">
                {children}
                {tour && (
                    <Button icon={PlayCircle} compact onClick={() => navigate(queueTour(tour))}>
                        Xem trực tiếp trên màn hình
                    </Button>
                )}
            </div>
        </details>
    );
}

function Bullet({ children, variant = 'dot' }) {
    const icon =
        variant === 'check' ? (
            <CheckCircle2 size={17} className="mt-0.5 shrink-0 text-emerald-600" aria-hidden />
        ) : variant === 'warn' ? (
            <AlertTriangle size={17} className="mt-0.5 shrink-0 text-amber-600" aria-hidden />
        ) : variant === 'tip' ? (
            <Lightbulb size={17} className="mt-0.5 shrink-0 text-blue-600" aria-hidden />
        ) : (
            <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-slate-300" aria-hidden />
        );
    return (
        <li className="flex gap-3">
            {icon}
            <span className="min-w-0">{children}</span>
        </li>
    );
}

function ProTip({ children }) {
    return (
        <div className="guide-page__protip">
            <Lightbulb className="mt-0.5 shrink-0 text-amber-600" size={18} aria-hidden />
            <div className="min-w-0">{children}</div>
        </div>
    );
}

export default function Guide() {
    return (
        <div className="guide-page animate-in fade-in duration-300">
            <h2 className="section-title mb-4">Hướng dẫn</h2>
            <div className="guide-page__list-group">
                <Section id="bat-dau">
                    <p>
                        Thứ tự nên làm: chọn <strong>Năm làm việc</strong> → tạo gói <strong>Lãi suất</strong> → thêm{' '}
                        <strong>Khách hàng</strong> → lập <strong>Giao dịch</strong> → thu tiền ở <strong>bảng nợ</strong> của
                        khách → theo dõi ở <strong>Tổng quan</strong> và <strong>Báo cáo</strong>.
                    </p>
                    <ul className="guide-page__list">
                        <Bullet variant="check">
                            <strong>Năm làm việc</strong> chỉ lọc giao dịch. Khách hàng và các cấu hình (lãi suất, STK, thông
                            báo, người dùng) dùng chung mọi năm.
                        </Bullet>
                        <Bullet variant="check">
                            Chưa có hồ sơ khách thì <strong>tạo nhanh</strong> ngay trong form giao dịch: gõ tên rồi chọn
                            "Tạo mới".
                        </Bullet>
                    </ul>
                </Section>

                <Section id="dieu-huong">
                    <ul className="guide-page__list">
                        <Bullet>
                            <strong>Máy tính:</strong> menu bên trái dẫn tới mọi màn hình. Nút mũi tên cạnh logo thu menu về
                            dạng icon để bảng rộng hơn.
                        </Bullet>
                        <Bullet>
                            <strong>Điện thoại, máy tính bảng:</strong> thanh tab dưới đáy gồm Tổng quan, Giao dịch, Khách
                            hàng, Báo cáo và Cài đặt. Các trang còn lại (lãi suất, năm làm việc, người dùng, sao lưu, hướng
                            dẫn) nằm trong <strong>Cài đặt</strong>.
                        </Bullet>
                        <Bullet variant="tip">
                            App điện thoại tải giao diện từ web, nên bản cập nhật tự có khi mở lại app, không cần cài lại.
                        </Bullet>
                    </ul>
                </Section>

                <Section id="lai-suat">
                    <p>
                        Mỗi gói lãi có <strong>Mã</strong> (duy nhất, tự viết hoa), <strong>Lãi tháng (%)</strong>,{' '}
                        <strong>Tên hiển thị</strong> và ghi chú. Khi lập giao dịch bạn chọn một gói trong danh sách.
                    </p>
                    <ul className="guide-page__list">
                        <Bullet>
                            Mã nên viết liền, không dấu, ví dụ <code className="guide-page__code">TIEN_MAT</code>,{' '}
                            <code className="guide-page__code">THANH_LY</code>.
                        </Bullet>
                        <Bullet>
                            Lãi suất đi theo gói, không sửa riêng từng giao dịch. Cần mức khác thì tạo thêm gói.
                        </Bullet>
                        <Bullet variant="warn">Chỉ quản trị mới xóa được gói lãi, và phải nhập PIN.</Bullet>
                    </ul>
                    <ProTip>
                        <strong>Mẹo:</strong> đặt tên gói theo cách gọi quen ("Tiền mặt", "Thanh lý") để nhân viên chọn
                        đúng.
                    </ProTip>
                </Section>

                <Section id="giao-dich">
                    <ul className="guide-page__list">
                        <Bullet variant="check">
                            Bấm <strong>+</strong> để lập phiếu. Nội dung nhiều mặt hàng thì mỗi dòng bắt đầu bằng dấu{' '}
                            <code className="guide-page__code">-</code> để hiện thành từng dòng riêng.
                        </Bullet>
                        <Bullet variant="check">
                            Tìm khách theo tên, số điện thoại hoặc địa chỉ (phím mũi tên và Enter để chọn nhanh). Lọc theo{' '}
                            <strong>thời gian</strong> và <strong>trạng thái</strong>.
                        </Bullet>
                        <Bullet>
                            <strong>Tô màu</strong> các dòng cần chú ý; nút <strong>Cột</strong> chọn cột muốn hiện.
                        </Bullet>
                        <Bullet>
                            Bấm một lần vào giao dịch để xem chi tiết; trên máy tính bấm đúp để mở form sửa.
                        </Bullet>
                        <Bullet>
                            Trong form sửa, chọn <strong>Chưa trả / Đã trả</strong> rồi bấm <strong>Lưu giao dịch</strong>. Chọn
                            Đã trả thì nhập thêm ngày trả.
                        </Bullet>
                        <Bullet>
                            <strong>Số dòng/trang</strong> chọn sẵn 10, 25, 50, 100 hoặc "Nhập số…" để gõ số tùy ý (tối đa 500).
                        </Bullet>
                        <Bullet variant="tip">
                            Quản trị: tích nhiều dòng để xóa cùng lúc; nút <strong>Đồng bộ</strong> kéo các khoản chưa trả
                            của năm trước sang năm đang chọn. Trên máy tính có nút <strong>Xuất PDF</strong>.
                        </Bullet>
                    </ul>
                </Section>

                <Section id="chung-tu">
                    <p>
                        Mỗi giao dịch đính kèm được <strong>một ảnh chứng từ</strong> (hóa đơn, biên lai), chụp bằng camera
                        hoặc chọn file, ngay khi tạo hoặc khi sửa.
                    </p>
                    <ul className="guide-page__list">
                        <Bullet variant="check">
                            Khi xem ảnh: phóng to, thu nhỏ bằng nút, con lăn chuột hoặc phím <code className="guide-page__code">+</code>{' '}
                            <code className="guide-page__code">-</code>, <code className="guide-page__code">0</code> để về ban
                            đầu; xoay ảnh; kéo để di chuyển khi đã phóng to.
                        </Bullet>
                        <Bullet>Từ màn xem ảnh có thể tải ảnh xuống, đổi ảnh khác hoặc xóa ảnh.</Bullet>
                    </ul>
                </Section>

                <Section id="khach-hang">
                    <p>
                        Danh sách khách cho thấy tổng phải thu và lọc được <strong>Còn nợ / Đã tất toán</strong>. Bấm tên
                        khách để mở <strong>bảng nợ</strong>.
                    </p>
                    <ul className="guide-page__list">
                        <Bullet variant="check">
                            Trên bảng nợ: gọi, nhắn Zalo, tạo <strong>mã QR</strong> chuyển khoản (cần Cấu hình STK), xem{' '}
                            <strong>phiếu nợ</strong>, tải PDF / PNG / JPG, xem tất cả giao dịch.
                        </Bullet>
                        <Bullet variant="check">
                            <strong>Trả một phần:</strong> trừ lãi trước rồi tới gốc, khoản cũ nhất trước. Mỗi lần trả được ghi
                            vào nhật ký trả tiền.
                        </Bullet>
                        <Bullet variant="check">
                            <strong>Tất toán:</strong> đóng mọi khoản còn mở của khách trong năm đang chọn.
                        </Bullet>
                        <Bullet variant="warn">
                            <strong>Xóa khách hàng</strong> xóa luôn mọi giao dịch và nhật ký trả của khách đó. Chỉ quản trị
                            làm được, và phải nhập PIN.
                        </Bullet>
                    </ul>
                </Section>

                <Section id="bao-cao">
                    <ul className="guide-page__list">
                        <Bullet>
                            <strong>Tổng quan:</strong> số liệu nhanh của năm, công nợ theo khách và giao dịch gần đây.
                        </Bullet>
                        <Bullet>
                            <strong>Báo cáo:</strong> tổng còn nợ, đã thu, tỷ lệ thu hồi, phần nợ của 3 khách lớn nhất, và
                            biểu đồ top 10 khách theo nợ, theo gốc và lãi.
                        </Bullet>
                        <Bullet variant="tip">Muốn đối soát chi tiết, dùng bộ lọc ngày ở trang Giao dịch.</Bullet>
                    </ul>
                </Section>

                <Section id="phan-quyen">
                    <p>Có hai vai trò. Thao tác xóa luôn yêu cầu <strong>mã PIN quản trị</strong>.</p>
                    <div className="guide-page__role-grid">
                        <div className="guide-page__role-card guide-page__role-card--sale">
                            <p className="guide-page__role-title text-slate-900">Nhân viên bán hàng (SALE)</p>
                            <ul className="guide-page__role-list">
                                <li>• Xem danh sách, tổng quan, báo cáo</li>
                                <li>• Tạo / sửa giao dịch, khách hàng, gói lãi</li>
                                <li>• Ghi trả một phần, tất toán</li>
                                <li className="guide-page__role-muted">• Không xóa, không đồng bộ năm, không hủy lần trả</li>
                                <li className="guide-page__role-muted">• Không quản lý người dùng, sao lưu, STK, thông báo</li>
                            </ul>
                        </div>
                        <div className="guide-page__role-card guide-page__role-card--admin">
                            <p className="guide-page__role-title text-ink">Quản trị viên (ADMIN)</p>
                            <ul className="guide-page__role-list text-ink">
                                <li>• Toàn quyền thao tác</li>
                                <li>• Xóa giao dịch, khách, gói lãi (kèm PIN)</li>
                                <li>• Đồng bộ sang năm mới, hủy lần trả</li>
                                <li>• Người dùng, sao lưu, STK, thông báo, trang Thông tin</li>
                            </ul>
                        </div>
                    </div>
                    <ProTip>
                        <strong>Lưu ý:</strong> không chia sẻ PIN quản trị; đổi PIN khi có nhân viên nghỉ việc.
                    </ProTip>
                </Section>
            </div>
        </div>
    );
}
