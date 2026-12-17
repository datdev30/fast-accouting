/* Tour hướng dẫn trực tiếp trên màn hình (driver.js).
   Mỗi bước trỏ vào phần tử thật; bước không có phần tử đang hiện thì bỏ qua,
   nên cùng một tour dùng được cho desktop, điện thoại và cả hai vai trò. */

const PENDING_KEY = 'fa-pending-tour';
const isDebtPage = (path) => /^\/customers\/[^/]+\/debt$/.test(path);

export const TOURS = {
    app: {
        path: '/overview',
        ready: '[aria-label="Tổng hợp"]',
        steps: [
            { element: '[aria-label="Trang"]', title: 'Menu chính', description: 'Mọi màn hình nằm ở đây. Mục đang mở được tô đậm.' },
            { element: '.tabbar', title: 'Thanh tab', description: 'Trên điện thoại, chuyển nhanh giữa Tổng quan, Giao dịch, Khách hàng và Báo cáo.' },
            { element: '.tabbar a[href="/settings"]', title: 'Cài đặt', description: 'Các trang còn lại (lãi suất, năm làm việc, người dùng, sao lưu, hướng dẫn) nằm trong Cài đặt.' },
            { element: '[aria-label="Chọn năm làm việc"]', title: 'Năm làm việc', description: 'Chỉ lọc giao dịch theo năm. Khách hàng và các cấu hình dùng chung mọi năm.' },
            { element: '[aria-label="Thu gọn menu"]', title: 'Thu gọn menu', description: 'Thu menu về dạng icon để bảng rộng hơn.' },
            { element: '[aria-label="Tổng hợp"]', title: 'Tổng quan', description: 'Số liệu nhanh của năm đang chọn: còn phải thu, đã thu, giao dịch gần đây.' },
        ],
    },
    transactions: {
        path: '/transactions',
        ready: '[data-tour="tx-row"]',
        steps: [
            { element: '[aria-label="Thêm giao dịch"]', title: 'Thêm giao dịch', description: 'Mở form lập phiếu. Chưa có khách thì gõ tên và chọn "Tạo mới" ngay trong form.' },
            { element: 'input[placeholder="Tìm theo tên, số điện thoại, địa chỉ"]', title: 'Tìm khách', description: 'Gõ tên, số điện thoại hoặc địa chỉ. Dùng phím mũi tên và Enter để chọn nhanh.' },
            { element: '[aria-label="Bộ lọc"]', title: 'Bộ lọc', description: 'Lọc theo khoảng thời gian và trạng thái Chưa trả / Đã trả.' },
            { element: '[data-tour="tx-carry-over"]', title: 'Đồng bộ', description: 'Kéo các khoản chưa trả của năm trước sang năm đang chọn.' },
            { element: '[data-tour="tx-export"]', title: 'Xuất PDF', description: 'Xuất danh sách giao dịch ra file PDF.' },
            { element: '[aria-label="Tô màu dòng"]', title: 'Tô màu', description: 'Tô màu các dòng cần chú ý để dễ nhìn.' },
            { element: '[aria-label="Ẩn hiện cột"]', title: 'Cột', description: 'Chọn cột muốn hiện trên bảng.' },
            { element: '[data-tour="tx-row"]', title: 'Một giao dịch', description: 'Bấm để xem chi tiết. Trên máy tính, bấm đúp để mở form sửa.' },
            { element: '[data-tour="tx-select"]', title: 'Chọn nhiều', description: 'Tích nhiều dòng để xóa cùng lúc (quản trị, cần PIN).' },
            { element: '[aria-label="Số giao dịch mỗi trang"]', title: 'Số dòng mỗi trang', description: 'Chọn sẵn hoặc chọn "Nhập số…" để gõ số tùy ý.' },
        ],
    },
    customers: {
        path: '/customers',
        ready: 'a[href$="/debt"]',
        steps: [
            { element: '[aria-label="Thêm khách hàng"]', title: 'Thêm khách hàng', description: 'Tạo hồ sơ khách: tên và thông tin liên hệ.' },
            { element: '[aria-label="Tổng quan khách hàng"]', title: 'Tổng phải thu', description: 'Tổng công nợ của mọi khách trong năm đang chọn.' },
            { element: '[aria-label="Tìm khách hàng"]', title: 'Tìm khách', description: 'Tìm theo tên, số điện thoại hoặc địa chỉ; lọc Còn nợ / Đã tất toán ở bên cạnh.' },
            { element: 'a[href$="/debt"]', title: 'Bảng nợ của khách', description: 'Bấm vào tên khách để mở bảng nợ của khách đó.', next: 'debt' },
        ],
    },
    debt: {
        match: isDebtPage,
        ready: () => firstVisible('[data-tour="debt-tiles"]') && !document.body.textContent.includes('Đang tải công nợ'),
        steps: [
            { element: '[data-tour="debt-tiles"]', title: 'Liên hệ và phiếu nợ', description: 'Gọi, nhắn Zalo, tạo mã QR chuyển khoản (cần cấu hình STK), xem phiếu nợ, tải PDF hoặc ảnh, xem tất cả giao dịch.' },
            { element: '[data-tour="debt-pay"]', title: 'Thu tiền', description: 'Trả một phần: trừ lãi trước rồi tới gốc, khoản cũ nhất trước. Tất toán: đóng mọi khoản còn mở trong năm.' },
            { element: '[aria-label="Lịch sử giao dịch"]', title: 'Lịch sử giao dịch', description: 'Các khoản của khách, lọc được theo khoảng ngày.' },
        ],
    },
    reports: {
        path: '/reports',
        ready: '.reports-kpis',
        steps: [
            { element: '.reports-kpis', title: 'Chỉ số', description: 'Tổng còn nợ, đã thu, tỷ lệ thu hồi và phần nợ của 3 khách lớn nhất.' },
            { element: '.reports-chart-card', title: 'Biểu đồ', description: 'Top 10 khách còn nợ nhiều nhất và gốc, lãi theo khách. Rê chuột hoặc chạm vào cột để xem số.' },
        ],
    },
    interest: {
        path: '/interest-configs',
        ready: '[aria-label="Thêm cấu hình"]',
        steps: [
            { element: '[aria-label="Thêm cấu hình"]', title: 'Thêm gói lãi', description: 'Mỗi gói có mã, lãi tháng (%) và tên hiển thị. Khi lập giao dịch bạn chọn gói từ danh sách.' },
        ],
    },
};

/** Phần tử đầu tiên khớp selector và đang hiện trên màn hình. */
const firstVisible = (selector) =>
    [...document.querySelectorAll(selector)].find((el) => el.getClientRects().length > 0) ?? null;

const tourFor = (name, pathname) => {
    const tour = TOURS[name];
    if (!tour) return null;
    return (tour.match ? tour.match(pathname) : tour.path === pathname) ? tour : null;
};

/** Đợi trang sẵn sàng (selector hiện ra hoặc hàm trả về true) tối đa 5 giây. */
const waitFor = (ready) => new Promise((resolve) => {
    const started = Date.now();
    const isReady = typeof ready === 'function' ? ready : () => firstVisible(ready);
    const tick = () => (isReady() || Date.now() - started > 5000 ? resolve() : setTimeout(tick, 150));
    tick();
});

/** Hẹn chạy tour khi tới trang của nó (trả về đường dẫn cần mở). */
export function queueTour(name) {
    sessionStorage.setItem(PENDING_KEY, name);
    return TOURS[name]?.path;
}

/** Chạy tour đang hẹn nếu trang hiện tại là trang của tour đó. */
export async function runPendingTour(pathname) {
    const name = sessionStorage.getItem(PENDING_KEY);
    const tour = name && tourFor(name, pathname);
    if (!tour) return;
    sessionStorage.removeItem(PENDING_KEY);
    if (tour.ready) await waitFor(tour.ready);

    const [{ driver }] = await Promise.all([import('driver.js'), import('driver.js/dist/driver.css')]);
    const steps = tour.steps
        .map(({ element, title, description, next }) => {
            const el = firstVisible(element);
            if (!el) return null;
            const popover = { title, description };
            if (next) {
                popover.nextBtnText = popover.doneBtnText = 'Mở bảng nợ';
                popover.onNextClick = (_el, _step, { driver: d }) => {
                    queueTour(next);
                    d.destroy();
                    el.click();
                };
            }
            return { element: el, popover };
        })
        .filter(Boolean);
    if (steps.length === 0) return;

    driver({
        steps,
        showProgress: steps.length > 1,
        progressText: '{{current}}/{{total}}',
        nextBtnText: 'Tiếp',
        prevBtnText: 'Trước',
        doneBtnText: 'Xong',
        popoverClass: 'fa-tour',
    }).drive();
}
