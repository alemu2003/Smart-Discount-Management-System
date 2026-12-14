# SDMS Oracle Integration Audit

Audit date: 2026-12-10

## Oracle objects found

The configured Oracle schema contains imported tables `SDMS_BASKETS`, `SDMS_BASKET_LINES`, `SDMS_PRODUCTS`, `SDMS_HOUSEHOLDS`, `SDMS_STORES`, `SDMS_CAMPAIGNS`, `SDMS_CAMPAIGN_HOUSEHOLDS`, `SDMS_COUPONS`, `SDMS_COUPON_PRODUCTS`, `SDMS_COUPON_REDEMPTIONS`, and other imported/staging tables. Operational identity tables `SDMS_USERS`, `SDMS_ROLES`, and `SDMS_SHOPS` are present.

The original operational tables expected by the application are absent: `SDMS_CUSTOMERS`, `SDMS_MEMBERSHIPS`, `SDMS_PRODUCT_CATALOG`, `SDMS_DISCOUNT_RULES`, `SDMS_SALES`, and `SDMS_SALE_DETAILS`. The reviewed proposal now adds versioned discount sets, product exclusions, audit log, and settings, for ten proposed operational tables in total. The additive proposal is `docs/central_admin_operational_schema.sql`; it has not been applied. Imported and staging data was not modified.

## Mock and local business data

- `frontend/src/App.jsx`: the former sample `initialData` and `sdms-prototype-data` business storage were removed. UI preferences and emoji recents remain in localStorage. Central Admin CRUD writes go through Oracle endpoints; shop-scoped manager/cashier resources are API reads. Manager non-POS record mutation is disabled until corresponding authorized write routes are provided.
- `frontend/src/SalesPOS.jsx`: POS now submits customer ID, catalog product IDs, payment method, amount, and quantities to the server; it displays a receipt only after a successful API response. The operational schema is absent, so the endpoint currently returns schema-not-ready. External payment providers are not connected.
- `frontend/src/Reports.jsx` / `frontend/src/reports.js`: reports now call `/api/reports` for all roles; browser-side report aggregation was removed. Report history is in-memory for the current session only.
- `frontend/src/App.jsx` chatbot: business answers call the fixed Oracle intent/SQL endpoint. The endpoint currently allows Central Admin only; other roles receive an authorization error, not a canned business answer.
- `frontend/src/App.jsx` Settings: profile and password use Oracle endpoints. Theme, date/currency display, notification and other interface preferences remain local. Business import was removed; snapshot export contains current API-loaded screen data.
- `frontend/src/discounts.js`: the approved tiers are not used as a fallback. The client preview reports a policy warning when Oracle rule rows are absent; the POS endpoint recalculates against Oracle rules.
- `frontend/src/api.js`: request helper is Oracle API-backed and throws on failures; `getAdminResource` treats missing tables as unavailable, not empty Oracle data.

## Exact existing route inventory affected by the operational schema

| Area | Existing routes | Required compatibility work |
|---|---|---|
| Accounts / operational audit | `GET/POST /api/users`, `PUT/DELETE /api/users/:userId`; `GET /api/auth/me`; `PUT /api/auth/profile`; `POST /api/auth/change-password` | Route account create/update/deactivate/profile/password writes through audit-safe data handling. Hashing and JWT remain in Node. Never audit `PASSWORD_HASH`. |
| Dashboards | `GET /api/admin/dashboard`, `GET /api/dashboard` | Update operational aggregates for receipt currency and new schema; preserve imported historical aggregation separately. |
| Shops | `GET/POST /api/admin/shops`, `PUT/DELETE /api/admin/shops/:shopId` | Shop records are FK targets and publication locks; prevent unsafe shop deletion/reassignment where operational rows exist. |
| Imported catalogue/classifications | `GET /api/admin/products`, `GET /api/admin/categories`, `GET /api/shop/resources/categories` | Remain read-only on `SDMS_PRODUCTS`; never make imported products directly sellable. |
| Operational catalogue | `GET/POST /api/admin/catalog-products`, `PUT/DELETE /api/admin/catalog-products/:id`, `GET /api/shop/resources/catalog-products` | Update field mapping for mandatory positive price and `TRACK_INVENTORY`; set stock null only when tracking is disabled. |
| Customers/memberships | `GET /api/admin/customers`, `POST/PUT/DELETE /api/admin/customers/:id`; `GET /api/admin/memberships`, `POST/PUT/DELETE /api/admin/memberships/:id`; `GET /api/shop/resources/customers`, `/memberships` | Move writes to package procedures if package-only DML is adopted; preserve authenticated shop scope for manager reads. |
| Discounts | `GET /api/admin/discount-rules`, legacy `POST /api/admin/discount-rules`, `PUT/DELETE /api/admin/discount-rules/:id`; `POST /api/admin/discount-rule-sets`, `PUT/DELETE /api/admin/discount-rule-sets/:ruleId`; `GET /api/shop/resources/discount-rules` | Replace legacy row shape with rule-set header, complete child rules, and per-rule exclusions. All publication must call the globally serialized package contract. Remove or return a clear deprecation error from legacy write routes; do not write legacy rows. There is currently no `GET /api/admin/discount-rule-sets` route. |
| POS/sales | `POST /api/shop/sales`; `GET /api/admin/sales`; `GET /api/shop/resources/sales` | `POST` must call only `PKG_SDMS_SALES.PROCESS_SALE`, use a client transaction ID/hash, and commit/rollback in Express. Sales GETs and response mapping must include stored currency and discount provenance. |
| Reports | `GET /api/reports` | Add currency-aware operational reporting; retain historical reports as source-unit historical data. There is no `/api/admin/reports` route in the current Express server. |
| Settings | `PUT /api/auth/profile`, `POST /api/auth/change-password`; interface preferences currently use localStorage | There is no `/api/settings` route. Add a Central Admin authorized endpoint for shared `SDMS_SYSTEM_SETTINGS` keys if server persistence is required; do not silently treat local UI preferences as DB settings. |
| Historical-only routes | `GET /api/admin/historical-sales`, `GET /api/admin/households` | Keep on imported tables, read-only and unmodified. Never map `STORE_ID` to `SHOP_ID`. |

Other existing auth/utility routes are `POST /api/auth/login`, `POST /api/auth/logout`, `POST /api/chatbot/query`, and `GET /api/health`. `POST /api/chatbot/query` is not a settings or operational rule writer.

## Missing or incomplete integration

- Operational POS endpoint currently writes sales directly in Express and returns schema-not-ready until its tables are installed. Before enabling the proposed schema, change Express to call the sole `PKG_SDMS_SALES.PROCESS_SALE` workflow and remove its direct inserts/stock writes. Shop Manager/Cashier create/update/deactivate endpoints for other business resources are not available.
- Several Central Admin and shop-scoped API routes return schema-not-ready until the additive script is reviewed/applied.
- The chatbot endpoint supports only Central Admin and imported/system queries; shop-scoped chatbot support is incomplete.
- Current single database user is assigned to a shop-manager role; there is no Central Admin account in `SDMS_USERS`, so a successful Central Admin API session cannot currently be exercised.
- The revised ten-table migration and PL/SQL dependency design are proposals only. No Oracle writes, DDL, package, or trigger changes were performed during this review.

## Integration status

The dashboard, role-scoped resource reads, report request paths, profile operations, and POS write path have Oracle endpoints. The application is not yet fully database-driven: current Oracle objects lack operational tables, shop-scoped non-POS mutations are incomplete, a Central Admin account is absent, and successful operational writes cannot be verified. The schema script must be checked against current `USER_TABLES` before manual use and must preserve imported and staging tables.
