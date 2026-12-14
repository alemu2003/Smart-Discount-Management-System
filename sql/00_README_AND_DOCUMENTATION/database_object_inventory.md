# Current SMARTDISCOUNT object inventory

Read-only Oracle inventory refreshed on 2026-12-12 for `SMARTDISCOUNT` / `XEPDB1`.

## APP tables and rows

All expected 18 APP tables are present; no unexpected APP table was found.

| Table | Rows | Table | Rows |
| --- | ---: | --- | ---: |
| `APP_CATEGORIES` | 20 | `APP_CUSTOMERS` | 240 |
| `APP_PRODUCTS` | 240 | `APP_SUPPLIERS` | 0 |
| `APP_MEMBERSHIPS` | 240 | `APP_DISCOUNT_RULE_SETS` | 1 |
| `APP_DISCOUNT_RULES` | 5 | `APP_DISCOUNT_RULE_EXCLUSIONS` | 0 |
| `APP_SALES` | 330 | `APP_SALE_DETAILS` | 796 |
| `APP_DISCOUNT_APPLICATIONS` | 260 | `APP_PAYMENTS` | 330 |
| `APP_STOCK_MOVEMENTS` | 8 | `APP_AUDIT_LOG` | 336 |
| `APP_SYSTEM_SETTINGS` | 1 | `APP_NOTIFICATIONS` | 0 |
| `APP_MIGRATION_RUNS` | 1 | `APP_MIGRATION_ID_MAP` | 2,758 |

The 8 stock movement rows predate this read-only audit and were preserved; no stock history was created during this task. Migration run 1 remains `COMPLETED`; no migration was rerun.

## Structural status

- 18 APP primary keys: enabled and validated.
- 31 APP foreign keys: enabled and validated.
- 172 APP check constraints and 13 unique constraints: enabled and validated.
- 61 APP indexes: valid.
- 17 APP sequences.
- Five APP views: valid.
- Five actual APP triggers: enabled and valid; see [`../06_TRIGGERS/00_trigger_inventory.md`](../06_TRIGGERS/00_trigger_inventory.md).
- APP functions, package specifications, and procedures are valid. One legacy `PKG_SDMS_SALES` package body is invalid because its specification is absent; exact diagnostics are in the final verification report. It was not modified.

Oracle reports all APP foreign keys enabled and validated, so existing rows passed reference validation. The audit made no changes.

`APP_CUSTOMERS` has 240 unique IDs. Phone audit: 0 NULL, 0 blank, 0 “Pending verification”, 0 invalid actual country-format numbers, 109 valid E.164 actual numbers, and 131 explicit country/customer-specific non-phone demo placeholders. See the final report and reversible phone backup in ignored `data/`.

The authoritative schema DDL is retained in `../15_APP_MOCK_MIGRATION/01_app_schema.sql`. Do not replay it on the live database.
