-- 001_initial_schema.sql
-- Nature Blends core schema (MySQL 8.0+ or MariaDB 10.6+, InnoDB, utf8mb4_unicode_ci).
-- Conventions:
--   * money is stored as INT paise (₹1 = 100 paise) — never floats
--   * all DATETIME columns are UTC (the app sets time_zone = '+00:00' per connection)
--   * this file is additive-only; never edit an applied migration — add a new one

CREATE TABLE admins (
  id            INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  email         VARCHAR(190) NOT NULL,
  name          VARCHAR(120) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  role          ENUM('owner','manager','staff') NOT NULL DEFAULT 'staff',
  is_active     TINYINT(1) NOT NULL DEFAULT 1,
  must_change_password TINYINT(1) NOT NULL DEFAULT 0,
  last_login_at DATETIME(3) NULL,
  created_at    DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at    DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_admins_email (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE customers (
  id               INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  email            VARCHAR(190) NOT NULL,
  name             VARCHAR(120) NOT NULL,
  phone            VARCHAR(20) NULL,
  password_hash    VARCHAR(255) NULL,          -- NULL = guest checkout customer (no login yet)
  is_guest         TINYINT(1) NOT NULL DEFAULT 1,
  marketing_opt_in TINYINT(1) NOT NULL DEFAULT 0,
  last_login_at    DATETIME(3) NULL,
  created_at       DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at       DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_customers_email (email),
  KEY ix_customers_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE customer_addresses (
  id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  customer_id INT UNSIGNED NOT NULL,
  label       VARCHAR(40) NULL,
  name        VARCHAR(120) NOT NULL,
  phone       VARCHAR(20) NOT NULL,
  line1       VARCHAR(190) NOT NULL,
  line2       VARCHAR(190) NULL,
  city        VARCHAR(80) NOT NULL,
  state       VARCHAR(80) NOT NULL,
  postal_code VARCHAR(12) NOT NULL,
  country     CHAR(2) NOT NULL DEFAULT 'IN',
  is_default  TINYINT(1) NOT NULL DEFAULT 0,
  created_at  DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at  DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  KEY ix_addr_customer (customer_id),
  CONSTRAINT fk_addr_customer FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- One table for admin and customer sessions. Only a SHA-256 hash of the cookie token is stored.
CREATE TABLE sessions (
  id           BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  token_hash   CHAR(64) NOT NULL,
  subject_type ENUM('admin','customer') NOT NULL,
  subject_id   INT UNSIGNED NOT NULL,
  ip           VARCHAR(45) NULL,
  user_agent   VARCHAR(255) NULL,
  created_at   DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  last_seen_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  expires_at   DATETIME(3) NOT NULL,
  revoked_at   DATETIME(3) NULL,
  UNIQUE KEY uq_sessions_token (token_hash),
  KEY ix_sessions_subject (subject_type, subject_id),
  KEY ix_sessions_expires (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE password_resets (
  id           BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  subject_type ENUM('admin','customer') NOT NULL,
  subject_id   INT UNSIGNED NOT NULL,
  token_hash   CHAR(64) NOT NULL,
  expires_at   DATETIME(3) NOT NULL,
  used_at      DATETIME(3) NULL,
  created_at   DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_reset_token (token_hash),
  KEY ix_reset_subject (subject_type, subject_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE audit_logs (
  id          BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  admin_id    INT UNSIGNED NULL,
  action      VARCHAR(60) NOT NULL,
  entity_type VARCHAR(40) NULL,
  entity_id   VARCHAR(40) NULL,
  summary     VARCHAR(255) NOT NULL,
  meta        JSON NULL,
  ip          VARCHAR(45) NULL,
  created_at  DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY ix_audit_created (created_at),
  KEY ix_audit_admin (admin_id, created_at),
  KEY ix_audit_entity (entity_type, entity_id),
  CONSTRAINT fk_audit_admin FOREIGN KEY (admin_id) REFERENCES admins(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE categories (
  id              INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name            VARCHAR(120) NOT NULL,
  slug            VARCHAR(140) NOT NULL,
  description     TEXT NULL,
  image_key       VARCHAR(160) NULL,
  sort_order      INT NOT NULL DEFAULT 0,
  is_active       TINYINT(1) NOT NULL DEFAULT 1,
  seo_title       VARCHAR(160) NULL,
  seo_description VARCHAR(320) NULL,
  created_at      DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at      DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_categories_slug (slug)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE products (
  id                 INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  category_id        INT UNSIGNED NOT NULL,
  name               VARCHAR(160) NOT NULL,
  slug               VARCHAR(180) NOT NULL,
  badge              VARCHAR(40) NULL,
  short_description  VARCHAR(400) NULL,
  description        TEXT NULL,
  benefits           JSON NULL,                 -- ["..", ".."]
  ingredients        TEXT NULL,
  usage_instructions TEXT NULL,
  specifications     JSON NULL,                 -- [{label, value}]
  status             ENUM('draft','active','archived') NOT NULL DEFAULT 'draft',
  is_visible         TINYINT(1) NOT NULL DEFAULT 1,
  is_featured        TINYINT(1) NOT NULL DEFAULT 0,
  tax_rate_bps       INT NULL,                  -- NULL = store default; 1800 = 18%
  hsn_code           VARCHAR(12) NULL,
  weight_grams       INT NULL,
  length_mm          INT NULL,
  width_mm           INT NULL,
  height_mm          INT NULL,
  seo_title          VARCHAR(160) NULL,
  seo_description    VARCHAR(320) NULL,
  created_at         DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at         DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_products_slug (slug),
  KEY ix_products_category (category_id, status, is_visible),
  KEY ix_products_status (status, is_visible, is_featured),
  FULLTEXT KEY ft_products_search (name, short_description, description),
  CONSTRAINT fk_products_category FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE RESTRICT,
  CONSTRAINT ck_products_tax CHECK (tax_rate_bps IS NULL OR (tax_rate_bps BETWEEN 0 AND 5000))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE product_variants (
  id                  INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  product_id          INT UNSIGNED NOT NULL,
  sku                 VARCHAR(64) NOT NULL,
  name                VARCHAR(120) NOT NULL,
  attributes          JSON NULL,               -- {"scent":"Chandan","format":"..."}
  price_paise         INT NOT NULL,
  sale_price_paise    INT NULL,
  compare_at_paise    INT NULL,
  stock               INT NOT NULL DEFAULT 0,
  low_stock_threshold INT NOT NULL DEFAULT 10,
  weight_grams        INT NULL,
  is_active           TINYINT(1) NOT NULL DEFAULT 1,
  is_default          TINYINT(1) NOT NULL DEFAULT 0,
  sort_order          INT NOT NULL DEFAULT 0,
  created_at          DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at          DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_variants_sku (sku),
  KEY ix_variants_product (product_id, is_active, sort_order),
  KEY ix_variants_stock (stock),
  CONSTRAINT fk_variants_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
  CONSTRAINT ck_variants_price CHECK (price_paise >= 0),
  CONSTRAINT ck_variants_sale CHECK (sale_price_paise IS NULL OR (sale_price_paise >= 0 AND sale_price_paise <= price_paise)),
  CONSTRAINT ck_variants_compare CHECK (compare_at_paise IS NULL OR compare_at_paise >= 0),
  CONSTRAINT ck_variants_stock CHECK (stock >= 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE price_history (
  id                   BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  variant_id           INT UNSIGNED NOT NULL,
  old_price_paise      INT NULL,
  new_price_paise      INT NOT NULL,
  old_sale_price_paise INT NULL,
  new_sale_price_paise INT NULL,
  admin_id             INT UNSIGNED NULL,
  source               VARCHAR(20) NOT NULL DEFAULT 'admin',   -- admin | bulk | seed
  created_at           DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY ix_price_history_variant (variant_id, created_at),
  CONSTRAINT fk_price_history_variant FOREIGN KEY (variant_id) REFERENCES product_variants(id) ON DELETE CASCADE,
  CONSTRAINT fk_price_history_admin FOREIGN KEY (admin_id) REFERENCES admins(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE product_images (
  id                INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  product_id        INT UNSIGNED NOT NULL,
  variant_id        INT UNSIGNED NULL,           -- NULL = applies to every variant
  storage_key       VARCHAR(160) NOT NULL,       -- e.g. products/nandini-sacred-dhoop
  original_filename VARCHAR(200) NULL,
  alt_text          VARCHAR(255) NULL,
  width             INT NULL,
  height            INT NULL,
  sort_order        INT NOT NULL DEFAULT 0,
  is_primary        TINYINT(1) NOT NULL DEFAULT 0,
  created_at        DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY ix_images_product (product_id, sort_order),
  KEY ix_images_variant (variant_id),
  KEY ix_images_key (storage_key),
  CONSTRAINT fk_images_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
  CONSTRAINT fk_images_variant FOREIGN KEY (variant_id) REFERENCES product_variants(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE inventory_movements (
  id           BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  variant_id   INT UNSIGNED NOT NULL,
  change_qty   INT NOT NULL,
  stock_after  INT NOT NULL,
  reason       ENUM('initial','restock','adjustment','order','cancellation','return','correction') NOT NULL,
  reference_type VARCHAR(20) NULL,
  reference_id   VARCHAR(40) NULL,
  note         VARCHAR(255) NULL,
  admin_id     INT UNSIGNED NULL,
  created_at   DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY ix_inv_variant (variant_id, created_at),
  KEY ix_inv_created (created_at, reason),
  CONSTRAINT fk_inv_variant FOREIGN KEY (variant_id) REFERENCES product_variants(id) ON DELETE CASCADE,
  CONSTRAINT fk_inv_admin FOREIGN KEY (admin_id) REFERENCES admins(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE coupons (
  id                 INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  code               VARCHAR(40) NOT NULL,
  description        VARCHAR(255) NULL,
  type               ENUM('percent','fixed') NOT NULL,
  value              INT NOT NULL,             -- percent: basis points (1000 = 10%); fixed: paise
  min_order_paise    INT NOT NULL DEFAULT 0,
  max_discount_paise INT NULL,
  starts_at          DATETIME(3) NULL,
  ends_at            DATETIME(3) NULL,
  usage_limit        INT NULL,
  per_customer_limit INT NULL,
  applies_to         ENUM('all','products','categories') NOT NULL DEFAULT 'all',
  product_ids        JSON NULL,
  category_ids       JSON NULL,
  is_active          TINYINT(1) NOT NULL DEFAULT 1,
  created_at         DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at         DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_coupons_code (code),
  CONSTRAINT ck_coupons_value CHECK (value > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE shipping_methods (
  id               INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  code             VARCHAR(30) NOT NULL,
  name             VARCHAR(80) NOT NULL,
  description      VARCHAR(255) NULL,
  rate_paise       INT NOT NULL DEFAULT 0,
  free_above_paise INT NULL,
  eta_text         VARCHAR(60) NULL,
  is_active        TINYINT(1) NOT NULL DEFAULT 1,
  sort_order       INT NOT NULL DEFAULT 0,
  UNIQUE KEY uq_shipping_code (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE carts (
  id          BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  token_hash  CHAR(64) NOT NULL,
  customer_id INT UNSIGNED NULL,
  coupon_code VARCHAR(40) NULL,
  created_at  DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at  DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_carts_token (token_hash),
  KEY ix_carts_customer (customer_id),
  KEY ix_carts_updated (updated_at),
  CONSTRAINT fk_carts_customer FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE cart_items (
  id         BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  cart_id    BIGINT UNSIGNED NOT NULL,
  variant_id INT UNSIGNED NOT NULL,
  quantity   INT NOT NULL,
  added_at   DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_cart_variant (cart_id, variant_id),
  CONSTRAINT fk_cart_items_cart FOREIGN KEY (cart_id) REFERENCES carts(id) ON DELETE CASCADE,
  CONSTRAINT fk_cart_items_variant FOREIGN KEY (variant_id) REFERENCES product_variants(id) ON DELETE CASCADE,
  CONSTRAINT ck_cart_qty CHECK (quantity BETWEEN 1 AND 99)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE orders (
  id                   INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  order_number         VARCHAR(20) NOT NULL,
  customer_id          INT UNSIGNED NOT NULL,
  email                VARCHAR(190) NOT NULL,
  phone                VARCHAR(20) NOT NULL,
  customer_name        VARCHAR(120) NOT NULL,
  status               ENUM('pending','confirmed','processing','packed','shipped','delivered','cancelled','returned') NOT NULL DEFAULT 'pending',
  payment_status       ENUM('pending','paid','failed','refunded','partially_refunded') NOT NULL DEFAULT 'pending',
  payment_method       ENUM('razorpay','cod','test') NOT NULL,
  currency             CHAR(3) NOT NULL DEFAULT 'INR',
  subtotal_paise       INT NOT NULL,     -- Σ unit price × qty (prices are tax-inclusive)
  discount_paise       INT NOT NULL DEFAULT 0,
  shipping_paise       INT NOT NULL DEFAULT 0,
  tax_paise            INT NOT NULL DEFAULT 0,   -- GST component already included in subtotal
  total_paise          INT NOT NULL,     -- subtotal − discount + shipping
  refunded_paise       INT NOT NULL DEFAULT 0,
  coupon_code          VARCHAR(40) NULL,
  shipping_method_code VARCHAR(30) NULL,
  shipping_method_name VARCHAR(80) NULL,
  ship_name            VARCHAR(120) NOT NULL,
  ship_phone           VARCHAR(20) NOT NULL,
  ship_line1           VARCHAR(190) NOT NULL,
  ship_line2           VARCHAR(190) NULL,
  ship_city            VARCHAR(80) NOT NULL,
  ship_state           VARCHAR(80) NOT NULL,
  ship_postal_code     VARCHAR(12) NOT NULL,
  ship_country         CHAR(2) NOT NULL DEFAULT 'IN',
  bill_same_as_ship    TINYINT(1) NOT NULL DEFAULT 1,
  bill_name            VARCHAR(120) NULL,
  bill_line1           VARCHAR(190) NULL,
  bill_line2           VARCHAR(190) NULL,
  bill_city            VARCHAR(80) NULL,
  bill_state           VARCHAR(80) NULL,
  bill_postal_code     VARCHAR(12) NULL,
  bill_country         CHAR(2) NULL,
  customer_notes       VARCHAR(500) NULL,
  tracking_number      VARCHAR(60) NULL,
  courier              VARCHAR(60) NULL,
  idempotency_key      CHAR(36) NOT NULL,
  placed_at            DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  confirmed_at         DATETIME(3) NULL,
  shipped_at           DATETIME(3) NULL,
  delivered_at         DATETIME(3) NULL,
  cancelled_at         DATETIME(3) NULL,
  created_at           DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at           DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_orders_number (order_number),
  UNIQUE KEY uq_orders_idempotency (idempotency_key),
  KEY ix_orders_placed (placed_at),
  KEY ix_orders_status_placed (status, placed_at),
  KEY ix_orders_payment (payment_status, placed_at),
  KEY ix_orders_customer (customer_id, placed_at),
  KEY ix_orders_geo (ship_state, ship_city),
  KEY ix_orders_coupon (coupon_code),
  CONSTRAINT fk_orders_customer FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE RESTRICT,
  CONSTRAINT ck_orders_totals CHECK (subtotal_paise >= 0 AND discount_paise >= 0 AND shipping_paise >= 0 AND total_paise >= 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Order lines are snapshots: names, SKU, category and price are copied at purchase time,
-- so later product/price edits never change historical orders.
CREATE TABLE order_items (
  id                  INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  order_id            INT UNSIGNED NOT NULL,
  product_id          INT UNSIGNED NULL,
  variant_id          INT UNSIGNED NULL,
  category_id         INT UNSIGNED NULL,
  product_name        VARCHAR(160) NOT NULL,
  variant_name        VARCHAR(120) NOT NULL,
  category_name       VARCHAR(120) NULL,
  sku                 VARCHAR(64) NOT NULL,
  image_key           VARCHAR(160) NULL,
  unit_price_paise    INT NOT NULL,
  quantity            INT NOT NULL,
  line_subtotal_paise INT NOT NULL,
  discount_paise      INT NOT NULL DEFAULT 0,
  tax_rate_bps        INT NOT NULL DEFAULT 0,
  tax_paise           INT NOT NULL DEFAULT 0,
  line_total_paise    INT NOT NULL,
  KEY ix_items_order (order_id),
  KEY ix_items_product (product_id),
  KEY ix_items_variant (variant_id),
  KEY ix_items_category (category_id),
  CONSTRAINT fk_items_order FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
  CONSTRAINT fk_items_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE SET NULL,
  CONSTRAINT fk_items_variant FOREIGN KEY (variant_id) REFERENCES product_variants(id) ON DELETE SET NULL,
  CONSTRAINT fk_items_category FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE SET NULL,
  CONSTRAINT ck_items_qty CHECK (quantity > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE order_status_history (
  id          BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  order_id    INT UNSIGNED NOT NULL,
  field       ENUM('status','payment_status') NOT NULL DEFAULT 'status',
  from_value  VARCHAR(30) NULL,
  to_value    VARCHAR(30) NOT NULL,
  note        VARCHAR(255) NULL,
  admin_id    INT UNSIGNED NULL,
  created_at  DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY ix_osh_order (order_id, created_at),
  KEY ix_osh_created (created_at),
  CONSTRAINT fk_osh_order FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
  CONSTRAINT fk_osh_admin FOREIGN KEY (admin_id) REFERENCES admins(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE order_notes (
  id         BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  order_id   INT UNSIGNED NOT NULL,
  admin_id   INT UNSIGNED NULL,
  body       TEXT NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY ix_notes_order (order_id),
  CONSTRAINT fk_notes_order FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
  CONSTRAINT fk_notes_admin FOREIGN KEY (admin_id) REFERENCES admins(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE payments (
  id                  BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  order_id            INT UNSIGNED NOT NULL,
  provider            ENUM('razorpay','cod','test','manual') NOT NULL,
  provider_order_id   VARCHAR(64) NULL,
  provider_payment_id VARCHAR(64) NULL,
  amount_paise        INT NOT NULL,
  status              ENUM('created','captured','failed','refunded') NOT NULL DEFAULT 'created',
  raw                 JSON NULL,
  verified_at         DATETIME(3) NULL,
  created_at          DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at          DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_payments_provider_payment (provider, provider_payment_id),
  KEY ix_payments_order (order_id),
  KEY ix_payments_provider_order (provider_order_id),
  CONSTRAINT fk_payments_order FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE refunds (
  id           BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  order_id     INT UNSIGNED NOT NULL,
  amount_paise INT NOT NULL,
  reason       VARCHAR(255) NULL,
  restocked    TINYINT(1) NOT NULL DEFAULT 0,
  provider_refund_id VARCHAR(64) NULL,
  admin_id     INT UNSIGNED NULL,
  created_at   DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY ix_refunds_order (order_id),
  KEY ix_refunds_created (created_at),
  CONSTRAINT fk_refunds_order FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
  CONSTRAINT fk_refunds_admin FOREIGN KEY (admin_id) REFERENCES admins(id) ON DELETE SET NULL,
  CONSTRAINT ck_refunds_amount CHECK (amount_paise > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE coupon_usage (
  id             BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  coupon_id      INT UNSIGNED NOT NULL,
  order_id       INT UNSIGNED NOT NULL,
  customer_id    INT UNSIGNED NOT NULL,
  discount_paise INT NOT NULL,
  created_at     DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_coupon_order (coupon_id, order_id),
  KEY ix_coupon_usage_customer (coupon_id, customer_id),
  CONSTRAINT fk_cu_coupon FOREIGN KEY (coupon_id) REFERENCES coupons(id) ON DELETE CASCADE,
  CONSTRAINT fk_cu_order FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
  CONSTRAINT fk_cu_customer FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE wishlists (
  customer_id INT UNSIGNED NOT NULL,
  product_id  INT UNSIGNED NOT NULL,
  created_at  DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (customer_id, product_id),
  CONSTRAINT fk_wish_customer FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE CASCADE,
  CONSTRAINT fk_wish_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE reviews (
  id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  product_id  INT UNSIGNED NOT NULL,
  customer_id INT UNSIGNED NULL,
  author_name VARCHAR(80) NOT NULL,
  rating      TINYINT NOT NULL,
  title       VARCHAR(120) NULL,
  body        TEXT NOT NULL,
  status      ENUM('pending','approved','rejected') NOT NULL DEFAULT 'pending',
  created_at  DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY ix_reviews_product (product_id, status),
  KEY ix_reviews_status (status, created_at),
  CONSTRAINT fk_reviews_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
  CONSTRAINT fk_reviews_customer FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE SET NULL,
  CONSTRAINT ck_reviews_rating CHECK (rating BETWEEN 1 AND 5)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE newsletter_subscribers (
  id         INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  email      VARCHAR(190) NOT NULL,
  source     VARCHAR(40) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  unsubscribed_at DATETIME(3) NULL,
  UNIQUE KEY uq_newsletter_email (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE contact_messages (
  id         INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name       VARCHAR(120) NOT NULL,
  email      VARCHAR(190) NOT NULL,
  phone      VARCHAR(20) NULL,
  message    TEXT NOT NULL,
  status     ENUM('new','read','archived') NOT NULL DEFAULT 'new',
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY ix_contact_status (status, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Key/value store for store configuration and editable website content (JSON values).
CREATE TABLE settings (
  `key`      VARCHAR(60) NOT NULL PRIMARY KEY,
  value      JSON NOT NULL,
  updated_by INT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  CONSTRAINT fk_settings_admin FOREIGN KEY (updated_by) REFERENCES admins(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- First-party behavioural events for the sales funnel. No IPs or personal data are stored:
-- visitor_id is a random first-party cookie value, hashed.
CREATE TABLE analytics_events (
  id          BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  event       ENUM('product_view','add_to_cart','checkout_started','order_placed','payment_completed') NOT NULL,
  visitor_hash CHAR(64) NOT NULL,
  customer_id INT UNSIGNED NULL,
  product_id  INT UNSIGNED NULL,
  order_id    INT UNSIGNED NULL,
  created_at  DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY ix_events_event_created (event, created_at),
  KEY ix_events_product (product_id, event, created_at),
  KEY ix_events_visitor (visitor_hash, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
