# SDMS Phase A: Mock-to-Oracle Migration Plan

**Status:** Preparation only. No Oracle DDL or DML was run. Phase B has not begun.

## Scope and source snapshot

This plan covers the persisted mock dataset at `data/sdms-demo-data.json`, the existing Oracle schema, and the application’s operational entities. Source SHA-256: `631dc95e93cec98241f0be10b7eee1f61e12bd2e3be1c387b4b6ed6a578bf4e5`.

| Entity | Source rows | Proposed destination / treatment |
|---|---:|---|
| Shops | 4 | Reuse existing `SDMS_SHOPS`; no import |
| User references | 3 | Reuse existing `SDMS_USERS` and `SDMS_ROLES`; no import |
| Categories | 20 | `APP_CATEGORIES` |
| Products | 240 | `APP_PRODUCTS` |
| Customers | 240 | `APP_CUSTOMERS`; do not alter the existing 5,943-row `SDMS_CUSTOMERS` |
| Memberships | 240 | `APP_MEMBERSHIPS` |
| Discount rule sets | 1 | `APP_DISCOUNT_RULE_SETS` |
| Discount rules | 5 | `APP_DISCOUNT_RULES` |
| Discount exclusions | 0 | No table/source rows to import in this version |
| Sales | 323 | `APP_SALES` |
| Sale detail lines | 788 | `APP_SALE_DETAILS` |
| Applied discount records | 253 | `APP_DISCOUNT_APPLICATIONS` |
| Audit events | 324 | `APP_AUDIT_LOG` |
| System settings | 1 | `APP_SYSTEM_SETTINGS` (one row per setting key) |
| Payments | 323 payment fields on sales | `APP_PAYMENTS`, one row per source sale; source stores payment inline |
| Stock movement history | 0 | No movement history exists in source. Preserve current stock snapshot on `APP_PRODUCTS`; do not invent movement rows. |

The mock source has 311 `COMPLETED` and 12 `CANCELLED` sales. All source FKs resolve, each of 788 detail rows is claimed exactly once, and the sale subtotal/discount/total aggregates reconcile. Customer email/phone, product SKU/barcode and sale client transaction IDs are unique. There are 3 `demoSeed:false` sales and the rest are seed records; all records in the file are included in the counts above.

## Oracle inventory

Read-only inventory was saved in [`SDMS_PHASE_A_ORACLE_INVENTORY_2026-12-11.json`](SDMS_PHASE_A_ORACLE_INVENTORY_2026-12-11.json). It reports current schema `SMARTDISCOUNT`, service `xepdb1`, 25 tables, 38 total relevant objects, and zero `APP_*` objects. `SDMS_CUSTOMERS` is valid and has 5,943 rows. Existing shops 6, 21, 22, and 23 are `ACTIVE`. Oracle users 1 (central admin), 41 (shop manager at shop 6), and 42 (cashier at shop 6) are active. The source’s operational references use shops 6/21/22/23 and cashier/audit actors 41/42, matching the live references.

`PKG_SDMS_SALES` appears as an invalid package body with no package specification in the inventory; preserve it and do not compile, replace, or depend on it for migration. The account has CREATE TABLE/SEQUENCE and broad ANY privileges. Phase B should use only schema-local `APP_*` objects and should not exercise ANY privileges. The current schema has no `SDMS_PRODUCT_CATALOG`, `SDMS_SALES`, or other operational source tables for these mock records.

## Proposed APP schema and mappings

All imported entities should use schema-local `APP_*` names. Every table gets `CREATED_AT`/`UPDATED_AT` where meaningful, with Oracle timestamps. Text lengths and numeric precision should be finalized against actual source maxima before Phase B; money uses `NUMBER(14,2)`, percentages `NUMBER(7,4)`, quantities `NUMBER(14,3)`, and IDs `NUMBER(12)` unless the existing app contract requires wider values.

| Table | Main fields / relationships |
|---|---|
| `APP_CATEGORIES` | `CATEGORY_ID` PK, name, description, status, timestamps |
| `APP_CUSTOMERS` | `CUSTOMER_ID` PK, customer code, first/last/full name, phone, email, country, city, address, status, registration date, timestamps, demo-seed flag |
| `APP_PRODUCTS` | `CATALOG_PRODUCT_ID` PK, `SHOP_ID` FK to `SDMS_SHOPS`, `CATEGORY_ID` FK to `APP_CATEGORIES`, SKU/barcode, department/commodity/brand/description/unit, unit/cost prices, current stock, reorder level, inventory tracking, status, timestamps, demo-seed flag |
| `APP_MEMBERSHIPS` | `MEMBERSHIP_ID` PK, number, `CUSTOMER_ID` FK to `APP_CUSTOMERS`, `SHOP_ID` FK to `SDMS_SHOPS`, start/end dates, completed months at seed, status, timestamps, demo-seed flag |
| `APP_DISCOUNT_RULE_SETS` | `RULE_SET_ID` PK, version/name/status/effective dates and timestamps (preserve source fields available in the JSON) |
| `APP_DISCOUNT_RULES` | `RULE_ID` PK, `RULE_SET_ID` FK, tier/sequence, month bounds, percent and other source rule fields |
| `APP_SALES` | Target `SALE_ID` PK, unique `CLIENT_TRANSACTION_ID`, non-unique source receipt number, `SHOP_ID` FK to `SDMS_SHOPS`, `CUSTOMER_ID`/`MEMBERSHIP_ID` nullable FKs to APP tables, `CASHIER_USER_ID` FK to `SDMS_USERS`, cashier name snapshot, sale timestamp, subtotal/discount/total/currency/status, optional rule/ruleset FKs, demo-seed flag, timestamps |
| `APP_SALE_DETAILS` | `SALE_DETAIL_ID` PK, target `SALE_ID` FK, `CATALOG_PRODUCT_ID` FK to `APP_PRODUCTS`, product name snapshot, quantity/unit price/subtotal/discount percent/amount/line total and optional rule references |
| `APP_DISCOUNT_APPLICATIONS` | `APPLICATION_ID` PK, target `SALE_ID` FK, customer/membership/ruleset FKs, completed months, tier, percentage/amount, applied timestamp |
| `APP_PAYMENTS` | `PAYMENT_ID` PK, unique target `SALE_ID` FK, payment method, amount received, change, currency, status/timestamp as available; one payment per source sale for faithful representation |
| `APP_AUDIT_LOG` | `AUDIT_ID` PK, actor FK to `SDMS_USERS` where non-null, action, source table name/key, event timestamp, and source entity mapping reference |
| `APP_SYSTEM_SETTINGS` | setting key PK, setting value/type, timestamps; preserve source object keys without storing secrets |
| `APP_MIGRATION_RUNS` | run ID PK, migration version, source hash, state (`STARTED`/`COMPLETED`/`FAILED`), started/finished timestamps, counts and error summary |
| `APP_MIGRATION_ID_MAP` | source entity + source key unique, source numeric ID nullable, target entity/ID, migration version/run FK; records deterministic mapping including collisions |

Use database FKs for relationships listed above. Do not copy shops, users, roles, or credentials. Existing source shop and user IDs are valid references. Existing customer rows remain isolated in `SDMS_CUSTOMERS`; the new mock customers are stored in `APP_CUSTOMERS`.

### IDs and uniqueness

Preserve source IDs for categories, products, customers, memberships, rule sets/rules, sale details, discount applications, and audit events. For sales, source `saleId` values 201, 202, and 203 each occur twice. Keep a target sale ID for the first occurrence and allocate 321, 322, and 323 for the second occurrence of those IDs, with ordering determined by ascending `clientTransactionId`. Store every association in `APP_MIGRATION_ID_MAP`; resolve details, discounts, and audit references using stable source row identity/client transaction key, not the ambiguous sale ID alone. `clientTransactionId` is unique and is the sale idempotency key. Preserve receipt strings as source data but do not enforce receipt uniqueness: `DEMO-001-000201`, `...202`, and `...203` each appear twice.

Do not trust source `nextIds`: product, customer, membership, and sale counters are below their source maxima (respectively 1121/1240, 151/240, 151/240, 204/320). Initialize new APP sequences only after loading from the actual maximum target IDs, including allocated sale IDs. Make SKU/barcode uniqueness shop-scoped if that matches the application contract; the source values are globally unique. Customer email/phone unique constraints should be conditional/normalized if empty or null values are permitted by the eventual schema. Keep source receipts non-unique.

## Migration procedure for Phase B

1. Take and verify a restorable Oracle backup; record backup ID, time, and restore test evidence. Confirm the JSON SHA-256 still matches this plan, and write a separate immutable source copy plus the source manifest.
2. Review/approve this plan and the DDL. Confirm handling of duplicate sales is accepted and the source shop/customer/customer-phone records are intended to be imported as fictional operational data.
3. Create only the APP tables, local indexes, constraints and sequences in a separately reviewed script. Do not alter existing tables, packages, triggers, roles, users, or grants.
4. Load staging/APP rows with a migration run ID. Process parent entities before dependent entities. Resolve each sale by `clientTransactionId`; use ID map for all child records. Batch commits may occur only at entity/batch boundaries, with run state and per-entity counts making resume idempotent. A retry must upsert by stable source key or skip an already verified row; it must never duplicate a sale/payment.
5. Write `COMPLETED` only after every row count and verification passes. On failure, mark the run failed, retain its error/count record, and resume from idempotency keys or remove only rows owned by that run inside APP tables. Never truncate/delete existing SDMS data as recovery.
6. Switch the application provider to Oracle only after the import is verified and Oracle routes support the required UI contracts. Keep explicit mock mode available for development; never silently fall back from Oracle errors to mock data.

## Verification gates

Before switching providers, run read-only checks and save results with the migration run:

- Exact entity counts against this manifest, including 323 sales, 788 details, 253 discounts, 324 audit events, and 323 payments.
- No duplicate migration source keys, no missing ID-map records, and no orphaned APP foreign keys.
- Sales resolve one-to-one by all 323 client transaction IDs; 323 target sale IDs are distinct; source duplicate receipts are retained with the expected three duplicate pairs.
- Sale detail counts per transaction and financial aggregates (subtotal, discount, total) match the source to currency precision; status counts remain 311/12.
- Payment methods, amount received, change, currency, and sale linkage match source rows.
- Product stock snapshot matches source exactly. Do not assert reconstructed movement history; none was supplied.
- Membership statuses and rule tiers match source, including tier thresholds represented by the source rules.
- Existing `SDMS_CUSTOMERS` count remains 5,943; all existing SDMS table counts and schema object definitions are unchanged from the pre-migration inventory.
- Repeat the import in a dry run or controlled retry and confirm counts remain unchanged and no duplicate rows are created.
- Exercise representative central-admin and shop-role reads/writes through the app against APP tables, including POS checkout, reports, products, customers, memberships, and discount views.

## Blockers and decisions for review

1. The backup is not known to be verified/restorable yet. Phase B must not begin until evidence is attached.
2. Three duplicate source sales IDs and three duplicate source receipt numbers require the mapping policy above. Client transaction IDs are stable and unique, so no source rows need to be discarded.
3. There is no stock movement collection. Only current stock and sales detail history are present; historical non-sale adjustments cannot be reconstructed.
4. Source payment data is one payment per sale, embedded on each sale. The proposed one-row `APP_PAYMENTS` model preserves that data and can be revised if the product requires split tenders.
5. Oracle’s `SDMS_CUSTOMERS` is a separate existing dataset (5,943 rows), while the mock has 240 customers. The plan keeps both untouched/separate; confirm this is desired before Phase B.
6. The existing package body is invalid and the existing schema lacks the operational catalog/sales tables. This migration should not repair or invoke that package; the application must use the new APP tables through its route layer.

**Phase A result:** source and schema inspected; migration mapping and verification gates prepared. No database objects or rows were changed. Phase B requires explicit review/approval of this plan.

## Follow-up preparation (2026-12-11)

The current JSON SHA-256 was recomputed and matches the manifest exactly. The DDL and migration artifacts are now prepared under `database/sql/15_APP_MOCK_MIGRATION/`; backup/restore status remains **unverified**, as detailed in [`SDMS_PHASE_A_BACKUP_EVIDENCE_2026-12-11.md`](SDMS_PHASE_A_BACKUP_EVIDENCE_2026-12-11.md). The complete transaction and child-link review is [`SDMS_PHASE_A_SALE_ID_REVIEW_2026-12-11.json`](SDMS_PHASE_A_SALE_ID_REVIEW_2026-12-11.json), and backend route compatibility is in [`SDMS_PHASE_A_BACKEND_INTEGRATION_PLAN.md`](SDMS_PHASE_A_BACKEND_INTEGRATION_PLAN.md). See [`SDMS_PHASE_A_MIGRATION_EXECUTION_REVIEW.md`](SDMS_PHASE_A_MIGRATION_EXECUTION_REVIEW.md) for runner idempotency and recovery review. No Oracle DDL or DML was run.

The user selected Option 2, adding `APP_SUPPLIERS`, `APP_STOCK_MOVEMENTS`, and `APP_NOTIFICATIONS` to the 15 prepared tables while retaining rule exclusions and both migration-control tables. These additions are now represented in the DDL, migration preflight, postflight SQL, and backend integration plan. The mock source contains no supplier, stock movement, or notification records, so the runner requires these tables to be empty and leaves them empty. See [`SDMS_REQUESTED_APP_TABLE_RECONCILIATION.md`](SDMS_REQUESTED_APP_TABLE_RECONCILIATION.md). An isolated restored Oracle target has not been found; schema/loader testing remains outstanding. No Oracle connection or write was made.
