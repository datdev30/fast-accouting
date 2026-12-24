# Thiết kế chuyển MongoDB sang Cloudflare D1

Trạng thái: web chạy trên D1 từ 2026-12-24 (bước 1 đến 6 đã xong). Lúc đổi sang D1, dữ liệu hai bên được đối chiếu và khớp. MongoDB chỉ còn giữ nhật ký thao tác. Giới hạn của D1 lấy từ tài liệu Cloudflare cùng ngày.

## 1. Quyết định chính

| Vấn đề | Chọn | Lý do |
|---|---|---|
| API chạy ở đâu | Giữ nguyên trên Vercel | PDF, ảnh Drive và Express không phải sửa |
| Vercel nối tới D1 | Qua một Worker nhỏ làm cổng | D1 chỉ nối trực tiếp được từ Worker. REST API của D1 bị giới hạn 1.200 lệnh / 5 phút cho cả tài khoản, vượt là bị chặn 5 phút |
| Code đọc ghi | Thêm `DATA_STORE=d1` cạnh `mongo` | `api/db/models.js` đã có sẵn chỗ chọn nguồn dữ liệu, các route gần như giữ nguyên |
| Dạng bảng | Mỗi collection một bảng; mảng lồng nhau lưu JSON | Bảng phân bổ của lần trả luôn được đọc và ghi nguyên khối |
| Ghi tiền | Gom vào một `batch()` | D1 chạy cả batch trong một transaction: xong hết hoặc không ghi gì |

```
Web / app  ->  API Express (Vercel)  ->  Worker cổng (khóa bí mật)  ->  D1
```

Không chọn chuyển cả API sang Worker trong đợt này: bcrypt và tạo PDF khó nằm trong 10 ms CPU mỗi request của gói Free, và đổi máy chủ cùng lúc với đổi database thì khó biết lỗi do đâu.

## 2. Dữ liệu có vừa D1 không

| Giới hạn (gói Free) | D1 cho phép | FastAccounting |
|---|---|---|
| Dung lượng một database | 500 MB | Rất nhỏ: bản sao lưu 02/01/2026 có 43 khách, 290 giao dịch |
| Dòng đọc mỗi ngày | 5 triệu | Một màn hình đọc cả bảng khoảng vài trăm tới vài nghìn dòng |
| Dòng ghi mỗi ngày | 100.000 | Rất xa |
| Cỡ một dòng | 2 MB | Cần đo cột `revisions` lớn nhất khi chạy thử |
| Tham số một câu lệnh | 100 | Danh sách mã truyền thành một tham số JSON qua `json_each(?)` |
| Khôi phục theo thời điểm | 7 ngày | Vẫn giữ chức năng sao lưu ra file |

## 3. Schema

Đã chạy thử trên SQLite 3.49 ở máy, chưa chạy trên D1.

```sql
CREATE TABLE customers (
  _id          TEXT PRIMARY KEY NOT NULL,
  id           TEXT UNIQUE,
  name         TEXT NOT NULL,
  contact_info TEXT,
  created_at   TEXT
);

CREATE TABLE transactions (
  _id                    TEXT PRIMARY KEY NOT NULL,
  id                     TEXT,
  working_year           INTEGER NOT NULL DEFAULT 2025,
  customer_id            TEXT NOT NULL,
  type                   TEXT NOT NULL,
  amount                 NUMERIC NOT NULL,
  content                TEXT NOT NULL,
  transaction_date       TEXT NOT NULL,
  interest_rate_snapshot NUMERIC NOT NULL,
  status                 TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'PAID')),
  closed_at              TEXT,
  final_interest         NUMERIC,
  final_months           NUMERIC,
  final_total            NUMERIC,
  closed_by_payment      TEXT,
  carried_from           TEXT,
  carried_lines          TEXT CHECK (carried_lines IS NULL OR json_valid(carried_lines)),
  image_drive_file_id    TEXT,
  image_mime_type        TEXT,
  image_original_name    TEXT,
  image_uploaded_at      TEXT,
  created_at             TEXT,
  UNIQUE (working_year, id),
  UNIQUE (working_year, carried_from)
);
CREATE INDEX transactions_year_customer ON transactions (working_year, customer_id);

CREATE TABLE payments (
  _id            TEXT PRIMARY KEY NOT NULL,
  working_year   INTEGER NOT NULL,
  customer_id    TEXT NOT NULL,
  amount         NUMERIC NOT NULL,
  payment_date   TEXT NOT NULL,
  note           TEXT NOT NULL DEFAULT '',
  interest_paid  NUMERIC,
  principal_paid NUMERIC,
  total_before   NUMERIC,
  total_after    NUMERIC,
  lines          TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(lines)),
  revisions      TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(revisions)),
  order_at       TEXT,
  created_by     TEXT,
  created_at     TEXT,
  voided_at      TEXT,
  voided_by      TEXT,
  replaces       TEXT
);
CREATE INDEX payments_year_customer ON payments (working_year, customer_id);

CREATE TABLE users (
  _id             TEXT PRIMARY KEY NOT NULL,
  username        TEXT NOT NULL UNIQUE,
  display_name    TEXT,
  role            TEXT,
  password_hash   TEXT NOT NULL,
  pin_hash        TEXT,
  legacy_password INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE interest_configs (
  _id            TEXT PRIMARY KEY NOT NULL,
  code           TEXT NOT NULL UNIQUE,
  name           TEXT NOT NULL,
  rate_per_month NUMERIC NOT NULL,
  description    TEXT
);

CREATE TABLE counters (
  _id  TEXT PRIMARY KEY NOT NULL,
  code TEXT NOT NULL UNIQUE,
  seq  INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE bank_account_config (
  _id              TEXT PRIMARY KEY NOT NULL,
  bank_code        TEXT NOT NULL,
  bank_name        TEXT NOT NULL,
  account_number   TEXT NOT NULL,
  account_holder   TEXT NOT NULL,
  qr_code_url      TEXT,
  default_add_info TEXT,
  createdAt        TEXT,
  updatedAt        TEXT
);

CREATE TABLE drive_oauth_config (
  _id                  TEXT PRIMARY KEY NOT NULL,
  refresh_token        TEXT NOT NULL,
  token_created_at     TEXT,
  google_account_email TEXT,
  createdAt            TEXT,
  updatedAt            TEXT
);

CREATE TABLE system_notifications (
  _id         TEXT PRIMARY KEY NOT NULL,
  title       TEXT NOT NULL,
  message     TEXT NOT NULL,
  level       TEXT NOT NULL DEFAULT 'info' CHECK (level IN ('info', 'warning', 'critical')),
  is_active   INTEGER NOT NULL DEFAULT 1,
  starts_at   TEXT,
  ends_at     TEXT,
  dismissible INTEGER NOT NULL DEFAULT 1,
  created_by  TEXT,
  updated_by  TEXT,
  createdAt   TEXT,
  updatedAt   TEXT
);

CREATE TABLE app_settings (
  _id                  TEXT PRIMARY KEY NOT NULL,
  current_working_year INTEGER NOT NULL DEFAULT 2025,
  app_info             TEXT CHECK (app_info IS NULL OR json_valid(app_info)),
  updated_at           TEXT,
  updated_by           TEXT
);

CREATE TABLE locks (
  _id        TEXT PRIMARY KEY NOT NULL,
  owner      TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

-- Luôn rỗng. Ghi vào đây lỗi khi mất khóa tiền, làm cả batch bị hủy.
CREATE TABLE lock_guard (ok INTEGER NOT NULL CHECK (ok = 1));
```

Quy tắc chuyển kiểu:

| MongoDB | D1 | Ghi chú |
|---|---|---|
| `_id` là ObjectId hoặc chuỗi | TEXT | ObjectId thành chuỗi 24 ký tự. Token đăng nhập vốn lưu chuỗi này nên không ai phải đăng nhập lại |
| Date | TEXT, `toISOString()` | Cùng một định dạng UTC nên so sánh và sắp xếp chuỗi cho đúng thứ tự thời gian |
| Boolean | 0 / 1 | Lớp model đổi lại `true` / `false`, vì client so sánh theo boolean |
| `lines`, `revisions`, `carried_lines`, `app_info` | JSON trong TEXT | Khi đọc, đổi các ngày bên trong về Date như Mongoose đang trả |
| Trường không có | NULL | `carried_lines` rỗng phải trả về `undefined`, không phải `null` |

Không đặt khóa ngoại cho `customer_id`: dữ liệu cũ có thể trỏ tới `customers.id` hoặc `customers._id`, code hiện xử lý cả hai. Muốn đặt thì chuẩn hóa dữ liệu ở một đợt riêng.

## 4. Code cần làm

### Worker cổng (`d1-gateway/`)

- Một đường duy nhất: `POST /batch`, nhận `[{ sql, params }]`, chạy `DB.batch()` rồi trả kết quả.
- Kiểm tra khóa bí mật ở header, so sánh thời gian không đổi. Khóa đặt bằng secret của Worker và biến môi trường của Vercel, không đưa vào repo (repo đang công khai).
- Ai có khóa này thì đọc ghi được toàn bộ database, giống `MONGODB_URI` hiện nay.

### Lớp model (`api/db/d1ModelFactory.js`)

Dùng lại schema Mongoose để ép kiểu, đặt mặc định và kiểm tra dữ liệu; chỉ phần đọc ghi chuyển sang SQL. Vì vậy vẫn cần gói `mongoose` sau khi bỏ MongoDB. Các điểm cần giữ:

- Điều kiện lọc dịch ra SQL, không tải cả bảng rồi lọc. Chỉ hỗ trợ toán tử đang dùng (`$or $and $in $gte $lte $gt $lt` và `null`); gặp toán tử lạ thì báo lỗi, không được bỏ qua.
- `save()` chỉ ghi các cột đã đổi, như Mongoose. Ghi cả dòng sẽ đè mất thay đổi của người khác.
- Giữ giá trị mặc định, `trim`, `required` và `createdAt` / `updatedAt` mà Mongoose đang tự làm.
- Lỗi UNIQUE đổi thành `code = 11000` để các chỗ bắt trùng mã vẫn chạy; sửa `utils/errors.js` để nhận lỗi này.
- Cổng không trả lời thì không tự gửi lại lệnh ghi, vì lệnh trước có thể đã ghi xong.

### Các chỗ phải sửa riêng

| Chỗ | Hiện tại | Trên D1 |
|---|---|---|
| `utils/counter.js` | Tìm, tạo, rồi `$inc` | Không phải sửa: `$inc` thành một câu `UPDATE ... RETURNING` |
| `middleware/moneyLock.js` | `findOneAndUpdate` + upsert | Không phải sửa: khóa còn hạn thì `INSERT` trùng `_id` và báo 11000 như MongoDB |
| `routes/payments.js` `applyPlan` | Ghi từng bản ghi, lỗi thì hoàn tác bằng tay | Một batch |
| `routes/transactions.js` tất toán nhiều khoản | Ghi từng khoản | Một batch. Đồng bộ năm đã là một batch qua `insertMany` |
| `routes/customers.js` xóa khách | Ba lệnh xóa rời | Một batch |
| `routes/backup.js` | `collection.bulkWrite` của Mongoose | Batch upsert; file sao lưu cũ (ObjectId) vẫn phải đọc được |
| Đếm giao dịch theo tháng | `aggregate` | Đọc ngày của các giao dịch trong năm rồi đếm ở API, dùng chung cho mọi nơi lưu |
| `scripts/backup-*.js` | Nối thẳng MongoDB | Dùng chung lớp model |

Mỗi batch ghi tiền mở đầu bằng câu kiểm tra còn giữ khóa. Nếu khóa đã hết hạn và người khác đang giữ thì câu này lỗi và cả batch bị hủy:

```sql
INSERT INTO lock_guard
SELECT EXISTS (SELECT 1 FROM locks WHERE _id = 'money' AND owner = ?);
-- các lệnh ghi
DELETE FROM lock_guard;
```

Sau mỗi lệnh sửa còn có một câu kiểm tra `changes()`, nên bản ghi cần sửa đã biến mất thì cả batch cũng bị hủy.

Phần này nằm ở `api/db/writeTogether.js`. Với MongoDB, hàm vẫn ghi lần lượt và hoàn tác bằng tay như trước; chỉ D1 mới an toàn khi máy chủ tắt giữa chừng.

### Độ trễ

Mỗi request gọi database nhiều lần nối tiếp (năm làm việc, người dùng, rồi dữ liệu), và mỗi lần đi qua thêm Worker. Đặt function Vercel gần vùng của D1, và gộp các câu đọc độc lập vào một batch nếu đo thấy chậm.

## 5. Chuyển dữ liệu

`api/scripts/mongo-to-d1.js`, mặc định chỉ xem trước; phải thêm `--apply` mới ghi. Script chỉ đọc MongoDB, không sửa gì ở đó.

1. **Kiểm tra trước.** Chuyển thử toàn bộ vào SQLite trong bộ nhớ có cùng schema, đối chiếu như mục 3, và liệt kê mọi lỗi trong một lần chạy. Dừng nếu có: trường lạ không có trong schema, trùng mã sau khi đổi sang chuỗi, thiếu trường bắt buộc, ngày hỏng, `customer_id` không khớp khách nào, dòng gần 2 MB.
2. **Ghi.** Chỉ ghi vào D1 trống, để chạy hai lần không trộn dữ liệu.
3. **Đối chiếu.** Đọc lại từ D1 và so với MongoDB:
   - số bản ghi từng bảng;
   - từng trường của từng bản ghi;
   - gốc, lãi, đã thu, còn nợ của từng khách theo từng năm, tính bằng đúng các hàm của API.

   Lệch một đồng cũng coi là không đạt. MongoDB có thay đổi trong lúc chuyển cũng không đạt.

Cách chạy, trong thư mục `api/`:

```powershell
npm run migrate:d1
```

Lệnh trên chỉ xem trước và không cần D1. Để ghi, đặt `D1_GATEWAY_URL`, `D1_GATEWAY_SECRET` rồi chạy:

```powershell
npm run migrate:d1 -- --apply
```

Script chỉ ghi vào database trống. Database đã chạy thử thì tạo lại cái mới, đổi `database_id` trong `d1-gateway/wrangler.jsonc`, chạy `npm run migrate:remote` và `npm run deploy` trước khi chuyển thật.

Bảng `locks` không chuyển. `drive_oauth_config` có token Google nên chuyển thẳng, không ghi ra file.

## 6. Các bước triển khai

| Bước | Việc | Xong khi |
|---|---|---|
| 1 | Schema và Worker cổng | Gọi được `/batch` có khóa; không có khóa thì bị từ chối |
| 2 | Lớp model D1, bộ đếm, khóa | Cùng một bộ test chạy đạt với MongoDB và SQLite ở máy |
| 3 | Chuyển các chỗ ghi nhiều bản ghi sang batch | Test cho lỗi giữa chừng: không bản ghi nào đổi |
| 4 | Sao lưu, khôi phục, đếm theo tháng | Khôi phục được file sao lưu cũ |
| 5 | Script chuyển dữ liệu, chạy thử với D1 riêng | Đối chiếu mục 5 đạt toàn bộ |
| 6 | Chuyển thật | Mục 7 |
| 7 | Dọn phần lưu dữ liệu chính trên MongoDB và Firestore khỏi code; giữ MongoDB cho nhật ký thao tác | Sau ít nhất 30 ngày chạy ổn |

Bộ test chung nằm ở `api/db/models.test.js`. Phần D1 luôn chạy bằng SQLite trong bộ nhớ (cần Node 22.5 trở lên); phần MongoDB chỉ chạy khi đặt `MONGODB_TEST_URI` trỏ vào `127.0.0.1`, và sẽ xóa dữ liệu trong database `fastaccounting_test` ở đó.

## 7. Ngày chuyển thật và cách quay lại

Làm trước, không ảnh hưởng người dùng:

- Gộp nhánh vào `main` và deploy. Chưa đặt `DATA_STORE` thì web vẫn dùng MongoDB.
- Đặt `D1_GATEWAY_URL` và `D1_GATEWAY_SECRET` trên Vercel, lấy từ `d1-gateway/.env.remote`.
- Tạo một thông báo hệ thống báo giờ bảo trì.

Ngày chuyển:

1. Đặt `READ_ONLY=1` trên Vercel rồi deploy lại. Web chỉ còn xem và đăng nhập; lưu gì cũng báo đang bảo trì.
2. Tải file sao lưu từ web.
3. Làm trống D1, trong thư mục `d1-gateway/`. Lệnh này xóa hết dữ liệu trong D1, chỉ chạy khi web còn dùng MongoDB:

   ```powershell
   npx wrangler d1 execute DB --remote --command "DELETE FROM payments; DELETE FROM transactions; DELETE FROM customers; DELETE FROM users; DELETE FROM interest_configs; DELETE FROM counters; DELETE FROM bank_account_config; DELETE FROM system_notifications; DELETE FROM app_settings; DELETE FROM drive_oauth_config; DELETE FROM locks;"
   ```

4. Chuyển dữ liệu, trong thư mục `api/`. Phải thấy dòng `ĐẠT` mới đi tiếp:

   ```powershell
   node --env-file=../d1-gateway/.env.remote scripts/mongo-to-d1.js --apply
   ```

5. Đặt `DATA_STORE=d1` trên Vercel và deploy lại, vẫn chỉ đọc. So tổng nợ và vài khách với số script đã in.
6. Bỏ `READ_ONLY` và deploy lại. Ghi thử một khoản nhỏ, trả một phần, hủy, xóa.

Quay lại:

- **Trước khi bỏ chỉ đọc:** đặt `DATA_STORE=mongo` và deploy lại, không mất gì.
- **Sau khi đã có dữ liệu mới trên D1:** đặt `READ_ONLY=1` và deploy lại, rồi chuyển ngược vào một database MongoDB mới, trong thư mục `api/`:

  ```powershell
  node --env-file=../d1-gateway/.env.remote scripts/d1-to-mongo.js --apply --db fastaccounting_2
  ```

  Thấy dòng `ĐẠT` thì đổi tên database trong `MONGODB_URI` thành `fastaccounting_2`, đặt `DATA_STORE=mongo`, bỏ `READ_ONLY` và deploy lại. Database cũ không bị đụng tới.

Web chạy trên D1 từ 24/12/2026. Dữ liệu cũ trong MongoDB đã sao lưu về máy và sẽ xóa sau khi nhật ký chạy ổn trên web; khi đó MongoDB chỉ còn bảng `audit_logs`. Khi các bảng cũ đã xóa thì không quay lại bằng cách đổi `DATA_STORE=mongo` được nữa, phải chuyển ngược như trên.

### Nhật ký thao tác (`audit_logs` trong MongoDB)

- Ghi mọi thao tác thêm, sửa, xóa, đăng nhập, đăng xuất, sao lưu, khôi phục và xuất PDF, kể cả thao tác bị từ chối. Không ghi việc mở xem danh sách và các lệnh xem trước.
- Mỗi dòng có: lúc nào, ai, thao tác gì, dữ liệu gửi lên, dữ liệu trước khi sửa hoặc xóa, kết quả, địa chỉ IP, thiết bị. Mật khẩu, PIN và token được che.
- Vẫn cần `MONGODB_URI` trên Vercel. MongoDB hỏng thì web vẫn chạy trên D1 nhưng thao tác lúc đó không có trong nhật ký, chỉ có dòng `Audit log failed` trong log của Vercel; mỗi lần ghi chậm thêm tối đa vài giây.
- Quản trị viên xem ở màn hình Nhật ký thao tác (`/audit-log`).
- File sao lưu không gồm nhật ký này. Nhật ký không tự xóa dòng cũ.

## 8. Chưa xác minh

- Vùng chạy function Vercel. Database `fast-accounting` đặt ở Asia Pacific, xem trên trang quản lý ngày 2026-12-24.
- Gói Cloudflare đang là gói miễn phí. Chép toàn bộ dữ liệu trong một batch chạy được, chưa vượt giới hạn CPU của Worker.
- Tốc độ trên Vercel. Đo từ máy ở Việt Nam: mỗi lượt gọi D1 khoảng 100 ms, MongoDB khoảng 50 ms; đa số màn hình 0,2 đến 0,4 giây.
- Xem trước trên MongoDB thật ngày 2026-12-24 đạt: 44 khách, 308 giao dịch, 2 lần trả, không có trường lạ. Chạy lại ngay trước khi chuyển.
