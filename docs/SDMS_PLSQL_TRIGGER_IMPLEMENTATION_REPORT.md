# SDMS APP PL/SQL Trigger Implementation Report

## Installed trigger inventory

Five additive triggers are installed and were confirmed `VALID` in `SMARTDISCOUNT/XEPDB1`.

| Trigger | Table | Event | Purpose | Verification |
|---|---|---|---|---|
| `APP_TRG_CUSTOMERS_UPDATED_AT` | `APP_CUSTOMERS` | Before update, each row | Always refresh the existing `UPDATED_AT` column | Temporarily nulled an existing test row's timestamp; trigger set it; transaction rolled back. |
| `APP_TRG_PRODUCTS_UPDATED_AT` | `APP_PRODUCTS` | Before update, each row | Always refresh the existing `UPDATED_AT` column | Same rollback test on an existing row; timestamp was set. |
| `APP_TRG_SALE_DETAIL_VALIDATE` | `APP_SALE_DETAILS` | Before insert/update, each row | Require `LINE_SUBTOTAL = ROUND(QUANTITY * UNIT_PRICE, 2)` | Valid line insert accepted; mismatched subtotal rejected with `ORA-20061`; rollback. |
| `APP_TRG_STOCK_MOVEMENT_VALIDATE` | `APP_STOCK_MOVEMENTS` | Before insert/update, each row | Enforce positive direction for receipt/return/transfer-in/opening balance and negative direction for sale/transfer-out | Valid adjustment accepted; positive sale movement rejected with `ORA-20064`; rollback. |
| `APP_TRG_DISCOUNT_APPLICATION_VALIDATE` | `APP_DISCOUNT_APPLICATIONS` | Before insert/update, each row | Require sale, customer, membership, rule set, rate and amount to match existing authoritative sale records; no membership policy is recalculated | Consistent row accepted; mismatched amount rejected with `ORA-20062`; rollback. |

## Design decisions

- Automatic audit logging was not added. `APP_PKG_SALES` and the API already insert `APP_AUDIT_LOG` rows in the caller's transaction; an audit trigger would duplicate events.
- Timestamp triggers use existing table columns and do not change the application transaction boundary.
- Validation triggers raise clear errors and do not commit, swallow exceptions, create synthetic stock movement records or calculate membership tiers.
- No trigger modifies `SDMS_*` tables or authentication records.

## Live preflight and execution evidence

`node scripts/deploy_app_triggers.cjs` performed a read-only preflight against the target. It confirmed exactly 18 APP tables, 31 enabled/validated APP foreign keys, all 13 required trigger columns, no trigger name conflicts at first installation, and zero existing detail, movement or discount-application rows that violated the proposed invariants.

The tool then created the five triggers. Its rollback behavior suite passed all eight assertions, including valid and rejected cases. The transaction rolled back. Counts before and after were identical: `APP_CUSTOMERS` 240, `APP_PRODUCTS` 240, `APP_SALE_DETAILS` 794, `APP_STOCK_MOVEMENTS` 6 and `APP_DISCOUNT_APPLICATIONS` 258. Sequence values can have gaps because Oracle sequences are nontransactional; no sequence was reset.

The installed trigger definitions are in [01_app_triggers.sql](../database/sql/18_APP_TRIGGERS/01_app_triggers.sql). Repeat the read-only check with `node scripts/deploy_app_triggers.cjs`. The script refuses partial/conflicting deployments and verifies an already installed valid set without replacing it. The initial DDL was additive; it did not drop or modify tables, sequences, APP package objects, SDMS objects or application data.

The existing cashier and Shop Manager sale package rollback/idempotency tests and APP PL/SQL rollback suite were run after installation and passed. The API CRUD/stock rollback suite also passed for all three roles. See the final system test report for exact scope and limits.
