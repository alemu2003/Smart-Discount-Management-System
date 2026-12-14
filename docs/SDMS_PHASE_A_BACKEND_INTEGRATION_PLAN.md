# SDMS APP schema backend integration plan

**Preparation only:** this plan does not change backend source or Oracle data. Existing frontend API URLs, JSON shapes, and authorization middleware remain the compatibility contract.

## Current integration shape

`backend/src/index.cjs` owns the HTTP routes and Oracle pool. The app currently selects an explicit Oracle or mock data provider; authentication remains backed by the existing Oracle users/roles in either mode. Admin CRUD routes query hard-coded `SDMS_*` table names and dashboard/report queries read operational SDMS tables. Consequently, adding APP tables alone will not move the app onto the imported dataset. A repository/service layer must translate the current route DTOs to `APP_*` tables while preserving each route URL, response key, pagination/filter behavior, and status/error codes.

## Route/domain adapters

| Existing API area | APP persistence mapping | Authorization to retain |
|---|---|---|
| `/api/admin/dashboard`, `/api/analytics`, `/api/reports` | Aggregate `APP_SALES`, `APP_SALE_DETAILS`, `APP_PRODUCTS`, `APP_CUSTOMERS`, `APP_MEMBERSHIPS`, `APP_DISCOUNT_APPLICATIONS`, `APP_AUDIT_LOG`, joined to existing `SDMS_SHOPS` and `SDMS_USERS` | Central admin retains cross-shop scope; shop roles remain constrained to `req.user.SHOP_ID` |
| `/api/admin/categories` | `APP_CATEGORIES` | `authenticateToken` + existing `requireCentralAdmin` |
| `/api/admin/customers` | `APP_CUSTOMERS`; do not read/write existing `SDMS_CUSTOMERS` for these mock operations | Existing central admin CRUD rules; preserve personal-data response shape |
| `/api/admin/catalog-products` / product admin reads | `APP_PRODUCTS` + `APP_CATEGORIES`, shops from `SDMS_SHOPS` | Central admin; server validates active shop and never trusts client shop scope |
| membership endpoints | `APP_MEMBERSHIPS` + `APP_CUSTOMERS`, tiers from `APP_DISCOUNT_RULES` | Preserve existing central-admin and shop-role checks; scope writes to authenticated shop where applicable |
| discount rule-set endpoints | `APP_DISCOUNT_RULE_SETS`, `APP_DISCOUNT_RULES`, `APP_DISCOUNT_RULE_EXCLUSIONS` | Existing central-admin restrictions and effective-date validation |
| supplier management (future capability; no current API or source rows) | `APP_SUPPLIERS` | Add only behind an explicitly authorized central-admin route; validate unique supplier code and status |
| settings | `APP_SYSTEM_SETTINGS` only for server-managed shared settings; existing personal UI preferences stay local until an API contract is approved | Do not store credentials or tokens; restrict writes to central admin |
| POS sale creation and receipt lookup | Transactional `APP_SALES`, `APP_SALE_DETAILS`, `APP_PAYMENTS`, optional `APP_DISCOUNT_APPLICATIONS`, `APP_AUDIT_LOG`; stock decrement within the same transaction | Authenticated cashier/manager only; derive cashier and shop from JWT, enforce active shop and product stock in Oracle transaction; use `CLIENT_TRANSACTION_ID` idempotency |
| stock history (future write path; no imported rows) | `APP_STOCK_MOVEMENTS` | Insert a movement only in the same transaction as the authorized stock change; derive actor/shop server-side, enforce before/after quantity consistency, never synthesize history during migration |
| notifications (future capability; no current notification API or source events) | `APP_NOTIFICATIONS` joined to existing `SDMS_USERS` and `SDMS_SHOPS` | Backend chooses recipient; reads and acknowledgement updates are limited to the authenticated recipient, with central-admin scope applied only where intended. Do not store credentials, tokens, SQL text, or unnecessary PII. |
| migration operations | `APP_MIGRATION_RUNS`, `APP_MIGRATION_ID_MAP` | Database migration utility only; never expose to general frontend roles |
| `/api/admin/shops` and authentication/user administration | Existing `SDMS_SHOPS`, `SDMS_USERS`, `SDMS_ROLES` only | Keep current central-admin restrictions; migration never seeds or mutates identity data |

No route may accept a user ID, role, or shop ID from the request as an authorization decision. Scope is derived from verified token claims and rechecked in SQL. Oracle errors must not fall back to mock provider responses.

## DTO and behavior compatibility

Keep the existing `/api` route names, request property names, response envelopes, casing, pagination, and report labels. Implement explicit adapters for Oracle column names and frontend camel-case JSON. Retain POS receipt fields, product stock/price fields, customer full/contact/location fields, membership status/tier labels, and report date/shop/customer/payment filters. Preserve existing `isDemo` semantics based on provider mode. Do not expose `PASSWORD_HASH` or add new user/role fields to the operational responses.

Sale creation must be one Oracle transaction: lock/read current product rows, validate inventory, derive price and discount server-side, write sale/details/payment/discount/audit records, update stock, then commit. A repeated client transaction ID returns the already-created sale or a conflict-safe existing response and must not decrement stock twice. Cancelled source sales import as history and must not decrement stock again because the imported product stock is already the source’s current snapshot.

Reports should use Oracle-side aggregation and bounded pagination, with shop scope embedded in each query. Historical imported `SDMS_*` analytical datasets remain separate from APP operational metrics unless the current API already intentionally combines labeled sources.

## Deployment sequence after approvals

1. Obtain and review verified backup/restore evidence and a fresh schema inventory.
2. Review and apply `database/sql/15_APP_MOCK_MIGRATION/01_app_schema.sql` in a controlled window; spool output and compare all pre-existing object definitions/counts.
3. Run the data migration with its source hash and migration run ID, validate all row/FK/totals checks, and retain spool/manifest.
4. Implement adapters behind an explicit configuration switch while mock mode remains available. Do not enable Oracle writes until schema and repository contract checks pass.
5. Verify API contract snapshots for all three roles, POS duplicate submission, stock concurrency, reports, admin CRUD, and 403/404/409/503 behavior against an isolated restored/test database.
6. Enable by environment configuration, observe logs and reconciliation totals, and preserve a fast configuration rollback to mock/read-only mode. Database restore is a separate DBA recovery action, not the normal application rollback.

## Open integration decisions

- Existing Oracle routes point at SDMS operational names while this approved design uses APP names. Confirm APP-only adapter implementation is the intended deployment, rather than switching to the separate pre-existing SDMS DDL plan.
- Existing APP sale history includes duplicate receipt strings. Any API lookup by receipt must return the relevant transaction context or a collection; it cannot assume receipt uniqueness.
- Current source has no suppliers, stock movement events, or notification events. These three APP tables are expected to remain empty immediately after mock import. Imported product stock starts at its exact source snapshot; movement history begins only with future authorized transactions.
