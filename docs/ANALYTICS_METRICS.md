# Analytics metric definitions

Every number on the dashboard and analytics workspace is computed by SQL in `server/src/services/analytics.js` from
stored orders, order items, refunds, inventory and first-party events. The same definitions appear as tooltips in the UI.

## Which orders count

**Counted orders** = status in `confirmed, processing, packed, shipped, delivered, returned` **and** `payment_method ≠ 'test'`.
Pending (unpaid/unconfirmed) and cancelled orders are excluded from sales metrics. Test-mode orders are excluded unless an
owner enables *Settings → Analytics → Include test-mode orders* (a banner then appears on every analytics screen).

Orders are attributed to the period by `placed_at`; refunds by refund date. All periods are calendar days in the store
timezone (`store.timezone`, default **Asia/Kolkata**): e.g. "Today" = 00:00–24:00 IST, not UTC.

## Metrics

| Metric | Definition |
|---|---|
| Gross revenue | Σ unit price × qty over counted orders' items, **before** discounts. Prices are GST-inclusive. Excludes shipping |
| Discounts | Σ coupon discounts on counted orders |
| Refunds | Σ refunds issued in the period |
| Net revenue | Gross revenue − Discounts − Refunds (no double counting; shipping excluded) |
| Revenue (trend) | Σ item revenue after discounts per bucket, by order date (refunds are not bucketed) |
| Orders | Count of counted orders placed in the period |
| Average order value | Σ order totals (after discount, incl. shipping) ÷ orders |
| Products sold | Σ item quantities on counted orders |
| New customers | Customers whose **first ever** counted order is in the period |
| Returning customers | Customers with a counted order in the period whose first counted order was earlier |
| Repeat purchase rate | Share of the period's customers with ≥ 2 counted orders in total (up to the period end) |
| Pending orders | Current count of `pending` orders (snapshot, not period-based); tile footnote shows orders awaiting fulfilment |
| Visitor conversion | Distinct tracked visitors who placed an order ÷ distinct visitors who viewed a product, in the period. Shown only when tracked views exist |
| Inventory value at retail | Stock × current selling price. Cost is not tracked, so this is **not** a cost valuation |
| Days of cover | Stock ÷ (units sold in last 30 days ÷ 30) |
| Category order contribution | Share of orders containing ≥ 1 item of the category (orders can count in several categories) |
| Coupon revenue | Value of orders that used the coupon — **not** causal attribution |

## Real orders vs test orders (per view)

Dashboard and Analytics have a **Real orders / Include test** switch (`?test=1`). It changes only the current
view; the stored default stays in Settings → Analytics. Every revenue, order, customer, conversion and funnel
figure follows the same rule, and the dashboard shows how many test orders fall in the selected range.

## Store traffic

| Figure | Definition |
|---|---|
| Visitors | Distinct anonymous visitor ids (hashed first-party cookie) with any tracked event in the period |
| Product views | Number of product-page opens (`product_view` events) |
| Added to cart | Number of add-to-cart actions |
| Checkouts started | Number of visits to checkout with items in the cart |
| Most viewed products | Unique viewers per product, and the share of those viewers who added it to the cart |

Admin pages are not tracked, and visitors who block cookies are not counted.

## Launch checklist

Until the required steps are done, the dashboard shows **Get ready to sell**: final prices
(Settings → Pricing), confirmed GST (Settings → Tax), complete product details (no empty specification values or
`[TO CONFIRM]`), reviewed policies (Content → Policies), live online payments (Razorpay keys on the server), and the
first real (non-test) order. Inviting a team member is listed as optional.

## Comparison periods

- *Previous period*: same number of days immediately before the range.
- *Previous month*: same dates shifted one calendar month back (clamped to month end, e.g. 31 Mar → 28/29 Feb).
- *Previous year*: same dates one year earlier.
Change % = (current − previous) ÷ previous. When the previous value is 0, the UI shows "— new" instead of an infinite %.
Conversion change is shown in percentage **points**.

## Insights

Rule-based statements filled with real numbers (`server/src/lib/insights.js`), each with a minimum-data guard:
net-sales change (≥ 5 orders in both periods, |Δ| ≥ 10%), AOV change (≥ 15%), rising products (≥ 5 units and ≥ +50%),
slowing products (≥ 5 previous units, ≥ 50% drop), replenishment (low/out of stock *and* sold in the last 30 days, with
days of cover), category concentration (≥ 40% share), in-stock products with no sales (ranges ≥ 14 days with ≥ 5 orders),
repeat-rate change (≥ 10 customers both periods, ≥ 5 pts), top coupon (≥ 3 uses). No generative text is used.

## Funnel

Steps (distinct visitors): product view → add to cart → checkout started → order placed → paid online. Events are recorded
server-side when those API calls happen, keyed by a random first-party cookie (hashed); no IPs or user agents are stored;
bots are skipped by user-agent. The funnel shows an empty state until real events exist.

## Demo data

The production server never generates demo data. The UI fixture server in `tests/ui-fixture/` (for interface review
without a database) serves generated data marked `demo: true`, which the admin renders with a striped **DEMO DATA** banner.
