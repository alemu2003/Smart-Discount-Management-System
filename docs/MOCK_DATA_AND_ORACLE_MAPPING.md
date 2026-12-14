# SDMS demonstration data and Oracle mapping

## Provider boundary

`backend/src/mockStore.cjs` owns the persistent demonstration dataset in `data/sdms-demo-data.json`; `backend/src/mockApi.cjs` is the HTTP provider. The dataset is initialized once from seed `0x5D15C0DE`, using the fixed anchor `2026-12-11T12:00:00Z`. It is stored outside React state, validates foreign-key-like references on load and save, and uses atomic replacement when saved. The mode is selected explicitly with `SDMS_DATA_MODE=MOCK` or `ORACLE`. Authentication, account identity and role/shop assignment remain Oracle-backed in either mode.

The mock identifiers reuse the existing Oracle shop IDs 6, 21, 22 and 23. The current Oracle installation has one active cashier (user 42) assigned to shop 6, so seeded transactions are associated with that shop and authenticated cashier; the provider does not create users or roles. A read-only reference check on 2026-12-11 confirmed the three existing role codes and these shop assignments. The generated operational customer, product, membership and transaction IDs are synthetic and must not be copied into Oracle without an explicit migration and collision check. Seeded rows carry `demoSeed: true`; user-created rows carry `demoSeed: false`.

The version 2 deterministic seed contains 240 fictional international customer profiles, 20 categories, 240 catalogue entries, 240 memberships, completed transactions, sale details, discount applications, one global five-tier membership policy, and audit records. Customer emails use unique name-matched `@example.test` addresses. The customer form now offers 245 country/territory options from `libphonenumber-js` metadata, and create/edit validation checks possible international numbers against the selected region. The existing 40-country seed profiles use checked E.164-format examples in `backend/src/seed-phone-numbers.json`. Product prices use RWF and do not come from Dunnhumby. A backup is written before reseeding by `node backend/src/reseedMockData.cjs`.

## Entity mapping

| Mock collection | Future Oracle object | Primary / unique identity | References and validation |
| --- | --- | --- | --- |
| `shops` | `SDMS_SHOPS` | `shopId` / `shopCode` | Shop code and normalized name unique; status active/inactive. Existing Oracle shop IDs are retained only as mock scope keys. |
| `users` | `SDMS_USERS` + `SDMS_ROLES` | Existing `userId` | Mock contains only role/shop reference snapshots for authorization-compatible relationships; never migrate credentials, hashes or role assignments from this collection. |
| `categories` | `SDMS_CATEGORIES` (prepared by frontend fields v2) | `categoryId` / unique name | Category name and meaningful description; referenced by operational products. |
| `products` | `SDMS_PRODUCT_CATALOG` plus v2 fields | `catalogProductId` / `(shopId, sku)` | FK to shop and category. Name, description, RWF cost/selling prices, unit, stock, reorder, status, and unique SKU/barcode are catalogue fields. Demo prices are illustrative only. |
| `customers` | `SDMS_CUSTOMERS` plus v2 country/city/address | `customerId` / customer code, email and phone | Fictional names, countries, cities, addresses, name-matched `@example.test` emails, and E.164-style possible numbers. These are operational test records, not registered customer data. |
| `memberships` | `SDMS_MEMBERSHIPS` | `membershipId` / `membershipNumber` | FKs to customer and shop; valid dates/status; active periods for the same customer/shop cannot overlap. |
| `rulesets` | `SDMS_DISCOUNT_RULE_SETS` | `ruleSetId` | Optional shop FK; effective date range and active/inactive status. Global policy has no shop ID. |
| `rules` | `SDMS_DISCOUNT_RULES` | `ruleId`, `(ruleSetId, sequence)` | FK to rule set; exactly five protected tier values: 0–5: 0%, 6–11: 1%, 12–23: 2%, 24–35: 3%, 36+: 4%. |
| `exclusions` | `SDMS_DISCOUNT_RULE_EXCLUSIONS` | Rule/product pair | FKs to rule set/rule and catalog product; currently empty in the seed. |
| `sales` | `SDMS_SALES` | `saleId` / receipt number / client transaction ID | FKs to shop, authenticated cashier, optional customer and membership; totals, payment method/status, and timestamps. |
| `saleDetails` | `SDMS_SALE_DETAILS` | `saleDetailId` | FKs to sale and product; product name/price snapshots; quantity and line subtotal/discount/total reconcile to sale. |
| `discountApplications` | Auditable sale-level record, represented by approved sales/detail columns or a future approved application table | `applicationId`, one per discounted sale | FKs to sale/customer/membership/rule set; records completed months, tier, rate and amount. Validate against the approved Oracle design before choosing a separate table. |
| `auditLog` | `SDMS_AUDIT_LOG` | `auditId` | Actor user, action, entity/table name, row key and event timestamp; retain demonstration marker. |
| `settings` | `SDMS_SYSTEM_SETTINGS` | `settingKey` | Typed value and description; currency is fixed to RWF for the seeded demo. |

## Oracle type and constraint guidance

Use the existing approved DDL in `database/sql/` as the source of exact Oracle column definitions. The intended families are numeric identity keys (`NUMBER`), names/codes/status (`VARCHAR2`), contact and descriptive text (`VARCHAR2`/`CLOB` as justified), currency and percentages (`NUMBER` with explicit scale), quantities (`NUMBER` with integer checks where required), dates (`DATE`), and event timestamps (`TIMESTAMP WITH TIME ZONE` where the approved design supports it). Use named primary keys, foreign keys, unique constraints, and check constraints for status, nonnegative monetary/quantity values, valid discount ranges and sale-total consistency where expressible. Add indexes on shop, customer, membership, product, sale date, cashier, sale detail, and audit lookup foreign keys.

Prefer the approved identity/sequence strategy already used in the deployment scripts. If sequences are used, allocate each table's sequence independently and do not assume the mock IDs can be retained. Verify all existing shop/user keys and unique values before loading any explicitly approved migration dataset. The current phase performs no Oracle migration and no DDL/DML.

## Migration order and rollback outline

1. Confirm a recoverable Oracle backup and capture a fresh schema inventory.
2. Reuse verified `SDMS_SHOPS`, `SDMS_ROLES`, and `SDMS_USERS`; do not recreate or rewrite authentication data.
3. Apply additive customer and product structures, followed by the versioned frontend field migration `database/sql/01_SCHEMA_AND_CONSTRAINTS/03_frontend_fields_v2.sql`, memberships and discount rule sets/rules/exclusions.
4. Apply sales, sale details, approved discount-application representation, audit, and settings objects.
5. Validate all keys, checks, shop/user assignments, policy tiers, and aggregate sale math before any data load.
6. Migrate only separately approved records after filtering demo seed rows and synthetic contacts. Keep Dunnhumby historical records in their existing source tables and reporting path.

Rollback should use a reviewed inverse migration that disables or removes only objects created by that migration, in reverse dependency order, and only after the required backup and approval. Never use blanket schema cleanup, cascade drops, staging truncation, or deletion of historical data. This document does not authorize or execute these steps.
