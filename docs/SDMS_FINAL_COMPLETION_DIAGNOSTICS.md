# SDMS final completion diagnostics

Captured 2026-12-11 against the configured Oracle 21c XE service `XEPDB1`. All database inspection was read only. No Oracle rows or schema objects were changed.

## Live database and API checks

- Express starts successfully and initializes an Oracle Thin pool. `GET /api/health` returned `connected` for `XEPDB1` as `SMARTDISCOUNT`.
- Oracle returned exactly 92,353 rows from `SDMS_PRODUCTS`. Its columns are `PRODUCT_ID`, `MANUFACTURER`, `DEPARTMENT`, `BRAND`, `COMMODITY_DESC`, `SUB_COMMODITY_DESC`, and `CURR_SIZE_OF_PRODUCT`. It has descriptive historical data, not selling price, shop, stock, or operational status.
- `SDMS_CUSTOMERS` and historical `SDMS_HOUSEHOLDS` exist. `SDMS_PRODUCT_CATALOG`, `SDMS_MEMBERSHIPS`, `SDMS_DISCOUNT_RULES`, `SDMS_DISCOUNT_RULE_SETS`, `SDMS_SALES`, and `SDMS_SALE_DETAILS` do not.
- With an active database-backed Central Admin token, `GET /api/admin/products?page=1&pageSize=3` returned HTTP 200 and reports 92,353 source records. This route is read only over imported products.
- Central Admin catalogue, membership, discount-rule, and sales list endpoints returned HTTP 503 `SCHEMA_NOT_READY`. Shop Manager and Cashier catalogue and sales endpoints returned the same explicit 503.
- Shop Manager and Cashier customer search returned HTTP 500. Its current query joins `SDMS_CUSTOMERS` to the absent `SDMS_SALES` table instead of returning an explicit schema readiness response.
- Unauthenticated probes of protected product/customer routes returned HTTP 401. This confirms the routes require JWT authentication.

## Why the POS has no products

Central Admin can browse imported `SDMS_PRODUCTS`; that is not the data source used by POS. `SalesPOS` searches `data.products`, and shop login populates that collection from `/api/shop/resources/catalog-products`. That endpoint reads `SDMS_PRODUCT_CATALOG`, which is absent. No historical product has a verified selling price or shop assignment, and the application correctly does not make those historical records sellable automatically.

The Central Admin product form and CRUD routes already support creating operational catalogue entries, with a source-product link and shop, price, stock and status fields. The operational table required by those routes is absent, so these actions currently return unavailable. The UI/backend currently permit optional price/stock, which must be reconciled with the approved schema's required positive price and explicit `TRACK_INVENTORY` mode before operational products are activated.

## Why creating the proposed tables alone would not fix checkout

The existing SQL proposal defines versioned discount sets (`RULE_SET_ID`, `RULE_SEQUENCE`, `RULE_TYPE`) and sales with required idempotency and currency fields (`CLIENT_TRANSACTION_ID`, `REQUEST_HASH`, `CURRENCY_CODE`), plus discount provenance. Current Express discount queries instead expect `SHOP_ID`, `MIN_MONTHS`, `MAX_MONTHS`, `EFFECTIVE_FROM`, and `STATUS` directly on `SDMS_DISCOUNT_RULES`; current sale inserts omit required idempotency/currency/provenance fields. Checkout therefore needs a code/schema integration change as well as additive DDL. The approved global defaults exist in the proposed migration, but no discount rules are currently installed in Oracle.

The current backend performs sale inserts directly in Express, rather than using the transaction package described in `docs/PLSQL_OPERATIONAL_DESIGN.md`. No database package objects exist according to the reviewed inventory. Membership date duration is currently computed with `TRUNC(MONTHS_BETWEEN(...))`, which needs validation against the approved completed-calendar-month boundary cases before it is accepted.

## Remaining blockers

1. Prepare and review a continuation migration that preserves the already-existing `SDMS_CUSTOMERS` table, sequence, constraints, and indexes. The initial-run SQL is intentionally guarded and will stop on those names; it must not be rerun unchanged.
2. Reconcile the migration/API contracts. Implement package-backed or otherwise transaction-safe sales persistence that matches the approved versioned rule schema, and make customer search return a useful scoped result or a clear unavailable response.
3. Complete the catalogue form and API contract: required selling price, explicit inventory tracking, stock only when tracking is enabled, real source-product snapshot, and shop-specific operational listing.
4. Reconcile the existing 5,942 generated customer profiles recorded in `docs/SDMS_CUSTOMERS_CREATION_AND_VERIFICATION.md` with the requirement to use actual registered customers. No customer or historical household rows were changed during this diagnostic pass.
5. Verify migration backup/recovery and migration postflight before enabling writes. No catalog prices, shop mappings, sales, or membership rows were fabricated.
6. Run authenticated end-to-end tests using approved application accounts and known test fixtures after the schema/code integration is in place. This pass did not create customers, memberships, or sales.

## Build check

`npm.cmd run build` succeeded on 2026-12-11. Vite emitted its existing warning that the minified JavaScript chunk exceeds 500 kB. This verifies frontend compilation only; it does not verify the unavailable Oracle-backed operational workflows.

`npm.cmd run test:roles` passed all 9 tests for frontend navigation, backend resource/dashboard role scope, the three configured roles, and the existing login/JWT flow.
