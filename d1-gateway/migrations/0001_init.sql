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
