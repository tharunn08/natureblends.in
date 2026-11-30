# API reference

JSON over HTTPS, same origin as the website. Money is integer **paise**. State-changing requests need the
`X-CSRF-Token` header equal to the `nb_csrf` cookie (set on any `/api` response). Errors: `{ error, fields?, details?, requestId }`
with 400 (validation; `fields` maps input paths to messages), 401, 403, 404, 409 (conflict: stock, state transition,
duplicate), 422, 429 (rate limit, `Retry-After`), 5xx.

## Public

| Method & path | Notes |
|---|---|
| `GET /api/health`, `GET /api/health/ready` | Liveness / readiness |
| `GET /api/settings/public` | Store info, content blocks, payment mode |
| `GET /api/categories`, `GET /api/categories/:slug` | |
| `GET /api/products?category&q&minPrice&maxPrice&inStock&featured&sort&page&pageSize&ids` | `sort`: featured, best_selling, newest, price_asc, price_desc, name |
| `GET /api/products/:slug` | Product, variants (price, stock, images), approved reviews, related. Records a `product_view` event |
| `POST /api/products/:slug/reviews` | Pending moderation |
| `GET /api/home` | Featured, best sellers (only when real sales exist), categories, approved reviews |
| `GET /api/cart?shipping=code` | Server quote: lines, subtotal, discount, shipping, inclusive GST, total, issues, `canCheckout` |
| `POST /api/cart/items` `{variantId, quantity}` · `PATCH /api/cart/items/:variantId` `{quantity}` · `DELETE …` | Stock-validated |
| `POST /api/cart/coupon` `{code}` · `DELETE /api/cart/coupon` | Validated server-side |
| `GET /api/checkout/options` | Payment methods available, shipping methods, saved addresses |
| `POST /api/checkout/start` | Funnel event |
| `POST /api/checkout` | `{idempotencyKey, email, name, phone, shipping{…}, billingSameAsShipping, billing?, shippingMethod, paymentMethod, notes?, marketingOptIn?}` → `{orderNumber, accessToken, payment?}` (Razorpay order details when online) |
| `POST /api/checkout/razorpay/verify` | `{razorpay_order_id, razorpay_payment_id, razorpay_signature}` — HMAC verified |
| `POST /api/orders/:number/pay` `{token}` | Retry online payment for an unpaid order |
| `GET /api/orders/:number?t=token` | Confirmation (signed token or signed-in owner) |
| `POST /api/orders/track` `{orderNumber, email}` | Public tracking (address reduced to city/state) |
| `POST /api/newsletter`, `POST /api/contact` | Rate-limited; contact has a honeypot |
| `POST /api/webhooks/razorpay` | Raw body, `X-Razorpay-Signature` HMAC |

## Customer account

`POST /api/auth/register|login|logout`, `GET /api/auth/me`, `POST /api/auth/password-reset/request|confirm`,
`PATCH /api/account/profile`, `POST /api/account/password`, `GET /api/account/orders`,
`GET|POST /api/account/addresses`, `PUT|DELETE /api/account/addresses/:id`, `GET|POST /api/account/wishlist`, `DELETE /api/account/wishlist/:productId`.

## Admin (`/api/admin`, session cookie + role permissions)

| Area | Endpoints |
|---|---|
| Auth | `POST auth/login`, `POST auth/logout`, `GET auth/me`, `POST auth/change-password` |
| Dashboard & analytics | `GET dashboard`, `GET analytics/{kpis,trend,orders,products,categories,customers,inventory,geography,discounts,funnel,insights,pipeline}`, `GET analytics/definitions`, `GET analytics/export/{trend,products,categories,customers,inventory,geography,discounts}.csv` — all accept `preset, from, to, compare, granularity, categoryId, productId` |
| Catalogue | `GET/POST products`, `GET/PUT/DELETE products/:id` (delete = archive), `POST products/:id/variants`, `PUT variants/:id`, `PATCH variants/:id/price`, `GET variants/:id/price-history`, `GET pricing`, `POST pricing/bulk`, `GET products-export.csv` |
| Images | `POST products/:id/images` (multipart `images[]`, optional `variantId`), `PATCH images/:id` (alt text, variant, primary), `POST products/:id/images/reorder`, `DELETE images/:id` |
| Categories | `GET/POST categories`, `PUT/DELETE categories/:id` |
| Inventory | `GET inventory?filter&q`, `POST inventory/:variantId/adjust`, `GET inventory/movements`, `GET inventory-export.csv` |
| Orders | `GET orders?q&status&payment&method&from&to&state&page`, `GET orders/:id`, `POST orders/:id/status`, `POST orders/:id/payment-status`, `POST orders/:id/refunds`, `POST orders/:id/notes`, `GET orders-export.csv` |
| Customers | `GET customers?q&segment&sort&page`, `GET customers/:id`, `GET customers-export.csv` |
| Coupons | `GET/POST coupons`, `PUT/DELETE coupons/:id` (used coupons are deactivated, not deleted) |
| Content & settings | `GET content`, `PUT content/:key`, `GET settings`, `PUT settings/:key`, `POST/PUT shipping-methods[/:id]` |
| Moderation | `GET reviews?status`, `PATCH reviews/:id`, `GET messages`, `PATCH messages/:id`, `GET newsletter-export.csv` |
| Security | `GET/POST admins`, `PATCH admins/:id`, `POST admins/:id/reset-password`, `GET sessions`, `DELETE sessions/:id`, `GET audit-logs` |
