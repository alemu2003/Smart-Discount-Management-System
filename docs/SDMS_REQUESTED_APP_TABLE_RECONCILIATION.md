# APP table set: Option 2 selected

**Preparation only.** The user selected the 15 prepared business tables plus `APP_SUPPLIERS`, `APP_STOCK_MOVEMENTS`, and `APP_NOTIFICATIONS`, for 18 tables total. `APP_DISCOUNT_RULE_EXCLUSIONS`, `APP_MIGRATION_RUNS`, and `APP_MIGRATION_ID_MAP` are retained. No Oracle DDL or DML has been run.

## Final table names

1. `APP_CUSTOMERS`
2. `APP_CATEGORIES`
3. `APP_PRODUCTS`
4. `APP_SUPPLIERS`
5. `APP_MEMBERSHIPS`
6. `APP_DISCOUNT_RULE_SETS`
7. `APP_DISCOUNT_RULES`
8. `APP_DISCOUNT_RULE_EXCLUSIONS`
9. `APP_SALES`
10. `APP_SALE_DETAILS`
11. `APP_DISCOUNT_APPLICATIONS`
12. `APP_PAYMENTS`
13. `APP_STOCK_MOVEMENTS`
14. `APP_AUDIT_LOG`
15. `APP_NOTIFICATIONS`
16. `APP_SYSTEM_SETTINGS`
17. `APP_MIGRATION_RUNS`
18. `APP_MIGRATION_ID_MAP`

The schema DDL also defines 17 `APP_SEQ_*` sequences, named PK/FK/unique/check constraints, and named indexes. All shop/user references point to existing `SDMS_SHOPS` and `SDMS_USERS`; there are no duplicate auth, role, or shop tables. `SDMS_CUSTOMERS` is not referenced for mock customer inserts and remains unchanged.

## Source coverage

The mock dataset has no supplier records, stock movement records, or notification events. The migration runner therefore treats those three tables as empty by design, refuses to proceed if they contain rows before import, and verifies they remain empty after import. It does not derive suppliers from product brands, notifications from user preferences, or historical movements from sales/current stock. Rule exclusions also have no source rows and remain empty.

Entities with source rows continue through `APP_MIGRATION_RUNS` and `APP_MIGRATION_ID_MAP`; stable source keys and reviewed sale mappings preserve resumability and duplicate sale resolution.

## Test and production gates

This machine has Oracle XE services and `sqlplus`, but no isolated restored Oracle database or backup/restore evidence was available. A fresh read-only inventory in the current review confirmed `SMARTDISCOUNT` / `xepdb1`, zero existing APP objects, 5,943 `SDMS_CUSTOMERS` rows, and enabled/validated primary keys on `SDMS_SHOPS.SHOP_ID` and `SDMS_USERS.USER_ID`. The local XE service is not an approved test target. The schema and loader still require execution against an isolated restored clone before final production approval. Production execution additionally requires verified restorable backup evidence and the user’s separate explicit approval.
