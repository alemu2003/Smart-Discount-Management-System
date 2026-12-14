# SDMS Phase B migration execution checklist

## Inspection performed

- Reviewed `scripts/migrate_mock_data_to_app.cjs`, `docs/SDMS_PHASE_B_MIGRATION_PREFLIGHT_2026-12-11.md`, the live read-only metadata capture `docs/SDMS_PHASE_B_PREFLIGHT_2026-12-11.json`, `database/sql/15_APP_MOCK_MIGRATION/01_app_schema.sql`, and `docs/SDMS_PHASE_A_MOCK_MANIFEST_2026-12-11.json`.
- The manifest source hash is `631dc95e93cec98241f0be10b7eee1f61e12bd2e3be1c387b4b6ed6a578bf4e5`.
- The live snapshot records 18 expected tables, 31 enabled/validated foreign keys, 60 valid indexes, and 17 sequences. It was captured on 2026-12-11; repeat the SELECT-only preflight immediately before any future execution because metadata can change.
- No migration DML, DDL, or destructive SQL was issued for this review.

## Exact foreign-key inventory in the live snapshot

| Child table | Constraint | Parent table | FK columns |
|---|---|---|---|
| APP_AUDIT_LOG | APP_FK_AUDIT_ACTOR | SDMS_USERS | ACTOR_USER_ID -> USER_ID |
| APP_AUDIT_LOG | APP_FK_AUDIT_SALE | APP_SALES | RELATED_SALE_ID -> SALE_ID |
| APP_DISCOUNT_APPLICATIONS | APP_FK_DISCOUNT_CUSTOMER | APP_CUSTOMERS | CUSTOMER_ID -> CUSTOMER_ID |
| APP_DISCOUNT_APPLICATIONS | APP_FK_DISCOUNT_MEMBERSHIP | APP_MEMBERSHIPS | MEMBERSHIP_ID -> MEMBERSHIP_ID |
| APP_DISCOUNT_APPLICATIONS | APP_FK_DISCOUNT_RULESET | APP_DISCOUNT_RULE_SETS | RULE_SET_ID -> RULE_SET_ID |
| APP_DISCOUNT_APPLICATIONS | APP_FK_DISCOUNT_SALE | APP_SALES | SALE_ID -> SALE_ID |
| APP_DISCOUNT_RULES | APP_FK_RULE_SET | APP_DISCOUNT_RULE_SETS | RULE_SET_ID -> RULE_SET_ID |
| APP_DISCOUNT_RULE_EXCLUSIONS | APP_FK_EXCLUSION_PRODUCT | APP_PRODUCTS | CATALOG_PRODUCT_ID -> CATALOG_PRODUCT_ID |
| APP_DISCOUNT_RULE_EXCLUSIONS | APP_FK_EXCLUSION_RULE | APP_DISCOUNT_RULES | RULE_ID -> RULE_ID |
| APP_DISCOUNT_RULE_SETS | APP_FK_RULESET_SHOP | SDMS_SHOPS | SHOP_ID -> SHOP_ID |
| APP_MEMBERSHIPS | APP_FK_MEM_CUSTOMER | APP_CUSTOMERS | CUSTOMER_ID -> CUSTOMER_ID |
| APP_MEMBERSHIPS | APP_FK_MEM_SHOP | SDMS_SHOPS | SHOP_ID -> SHOP_ID |
| APP_MIGRATION_ID_MAP | APP_FK_MAP_RUN | APP_MIGRATION_RUNS | RUN_ID -> RUN_ID |
| APP_NOTIFICATIONS | APP_FK_NOTIFICATION_SHOP | SDMS_SHOPS | SHOP_ID -> SHOP_ID |
| APP_NOTIFICATIONS | APP_FK_NOTIFICATION_USER | SDMS_USERS | RECIPIENT_USER_ID -> USER_ID |
| APP_PAYMENTS | APP_FK_PAYMENT_SALE | APP_SALES | SALE_ID -> SALE_ID |
| APP_PRODUCTS | APP_FK_PRODUCT_CATEGORY | APP_CATEGORIES | CATEGORY_ID -> CATEGORY_ID |
| APP_PRODUCTS | APP_FK_PRODUCT_SHOP | SDMS_SHOPS | SHOP_ID -> SHOP_ID |
| APP_SALES | APP_FK_SALE_CASHIER | SDMS_USERS | CASHIER_USER_ID -> USER_ID |
| APP_SALES | APP_FK_SALE_CUSTOMER | APP_CUSTOMERS | CUSTOMER_ID -> CUSTOMER_ID |
| APP_SALES | APP_FK_SALE_MEMBERSHIP | APP_MEMBERSHIPS | MEMBERSHIP_ID -> MEMBERSHIP_ID |
| APP_SALES | APP_FK_SALE_RULE | APP_DISCOUNT_RULES | RULE_ID -> RULE_ID |
| APP_SALES | APP_FK_SALE_RULESET | APP_DISCOUNT_RULE_SETS | RULE_SET_ID -> RULE_SET_ID |
| APP_SALES | APP_FK_SALE_SHOP | SDMS_SHOPS | SHOP_ID -> SHOP_ID |
| APP_SALE_DETAILS | APP_FK_DETAIL_PRODUCT | APP_PRODUCTS | CATALOG_PRODUCT_ID -> CATALOG_PRODUCT_ID |
| APP_SALE_DETAILS | APP_FK_DETAIL_RULE | APP_DISCOUNT_RULES | RULE_ID -> RULE_ID |
| APP_SALE_DETAILS | APP_FK_DETAIL_RULESET | APP_DISCOUNT_RULE_SETS | RULE_SET_ID -> RULE_SET_ID |
| APP_SALE_DETAILS | APP_FK_DETAIL_SALE | APP_SALES | SALE_ID -> SALE_ID |
| APP_STOCK_MOVEMENTS | APP_FK_MOVEMENT_ACTOR | SDMS_USERS | ACTOR_USER_ID -> USER_ID |
| APP_STOCK_MOVEMENTS | APP_FK_MOVEMENT_PRODUCT_SHOP | APP_PRODUCTS | (CATALOG_PRODUCT_ID, SHOP_ID) -> (CATALOG_PRODUCT_ID, SHOP_ID) |
| APP_STOCK_MOVEMENTS | APP_FK_MOVEMENT_SUPPLIER | APP_SUPPLIERS | SUPPLIER_ID -> SUPPLIER_ID |

All 31 are recorded as ENABLED and VALIDATED. The two shop/user parents are preserved authentication/operations tables; no shop, user, or role rows are part of the migration.

## Dependency and loader order

The FK-safe order for nonempty source entities is: `APP_MIGRATION_RUNS` (start tracking run), `APP_CATEGORIES`, `APP_CUSTOMERS`, `APP_PRODUCTS`, `APP_MEMBERSHIPS`, `APP_DISCOUNT_RULE_SETS`, `APP_DISCOUNT_RULES`, `APP_SALES`, then `APP_SALE_DETAILS`, `APP_DISCOUNT_APPLICATIONS`, `APP_PAYMENTS`, `APP_AUDIT_LOG`, and `APP_SYSTEM_SETTINGS`. The runner writes each `APP_MIGRATION_ID_MAP` row with its target row; each map references the already-created run. `APP_DISCOUNT_RULE_EXCLUSIONS`, `APP_SUPPLIERS`, `APP_STOCK_MOVEMENTS`, and `APP_NOTIFICATIONS` have no valid source rows and must remain empty. `APP_PRODUCTS`, memberships, sales, audit rows, and other cross references also depend on the existing SDMS shop/user keys verified by preflight.

## Runner review and code corrections

- Source validation checks the approved SHA, manifest counts, field lengths, relationship coverage, sale totals, detail ownership, and reviewed sale map before opening Oracle.
- The loader uses `clientTransactionId` as sale source key and target identity; reviewed target SALE_ID assignments keep source sale IDs 201/202/203 unique. Detail ownership follows `detailIds`. Discounts and sale audit events require an unambiguous reviewed association. Payments use the transaction ID and mapped sale ID. No unique receipt constraint is declared; the three duplicate receipt pairs are verified after loading.
- The runner commits per entity, with row and ID-map writes in the same transaction. A failed entity rolls back as a unit; prior committed entities are tracked and intended for mapped-row validation/resume. Final verification precedes `COMPLETED`; a failed final check leaves the run failed for inspection. Oracle sequence gaps after rollback are expected and do not imply committed rows.
- Corrected the settings retry lookup: APP_SYSTEM_SETTINGS has a VARCHAR2 primary key, while migration TARGET_ID is numeric. Retry now searches the row by SETTING_KEY and compares all mapped values.
- Removed the loader's before/after COUNT query against `SDMS_CUSTOMERS`, because the current direction is that the application and migration must not use that legacy customer table. The loader uses only `APP_CUSTOMERS` for mock customers. Historical preflight reports may retain the old count observation; they are not a migration dependency.
- `APP_MIGRATION_ID_MAP` uniqueness is global on `(SOURCE_ENTITY,SOURCE_KEY)` in the approved DDL, not run-scoped. The runner refuses untracked APP rows and conflicting prior maps, so a new source revision using colliding source keys requires manual reconciliation rather than automatic parallel loading.

## Backup and isolated restore gate

The SMARTDISCOUNT application account cannot inspect `V$DATABASE`, `V$BACKUP_SET`, or `V$RMAN_BACKUP_JOB_DETAILS` (the captured queries returned ORA-00942). It has no documented DBA/OS backup authority. Do not grant SYSDBA, catalog, or backup privileges to the application account merely to clear this gate, and do not run production RMAN operations from the app workstation.

Ask the Oracle DBA who administers the host/PDB to:

1. Identify and record database DBID, database/PDB names, service, Oracle version/edition, ARCHIVELOG status, current SCN, and timezone. Confirm the SMARTDISCOUNT target is `XEPDB1`.
2. Use the organization's approved RMAN destination and retention policy to take a database backup including the required archived redo. For a conventional RMAN environment, the DBA-controlled RMAN command pattern is `BACKUP DATABASE PLUS ARCHIVELOG;`; the DBA must first confirm capacity, archive-log mode, and recovery catalog/control-file configuration. Do not execute this command as SMARTDISCOUNT or without DBA review.
3. Record RMAN job/session identifiers, backup piece paths, completion time, DBID, checkpoint/recovery SCN, and checksums or storage-integrity evidence. Run RMAN `RESTORE DATABASE VALIDATE;` against the backup as an additional read check; validation alone is not a restore test.
4. Restore or RMAN-duplicate that backup to a separate isolated host/instance/service, not the production PDB. Keep the duplicate network-isolated from application clients and ensure its datafiles/control files cannot resolve to production paths. Recover it to the documented recovery point and open it under an unmistakably separate service.
5. On the isolated copy, capture DBID/PDB/service, confirm the recovery SCN, query SMARTDISCOUNT APP object counts/constraints and the preserved source dependencies, and compare selected object/row baselines to the production capture. Retain command logs and query output. If the DBA uses Data Pump instead, a consistent export can use `FLASHBACK_TIME`, but a SMARTDISCOUNT schema export is not a full-database restore point and does not by itself satisfy this whole-database recovery gate. Oracle documents consistent Data Pump export at [`FLASHBACK_TIME`](https://docs.oracle.com/en/database/oracle/oracle-database/19/sutil/oracle-data-pump-export-utility.html) and RMAN duplicate requirements in [Duplicating Databases](https://docs.oracle.com/en/database/oracle/oracle-database/21/bradv/rman-duplicating-databases.html).
6. Have the DBA sign a short evidence record identifying the backup ID/job, DBID, source PDB/service, recovery point, backup locations/checksums, isolated target identity, restore/duplicate command and completion output, and successful reconciliation. Store it as the JSON evidence file required by the runner and keep raw logs alongside it.

Until steps 1–6 are evidenced and a separate production execution approval is recorded, do not invoke the runner with `--execute`. Do not fabricate a backup evidence JSON or use `RESTORE DATABASE VALIDATE` as a substitute for isolated restoration.

## Final execution checklist (all must pass)

- [ ] DBA backup and isolated restore evidence is real, signed, current, and identifies the same production DBID/PDB/service and approved source SHA.
- [ ] Separate explicit production approval is received; evidence JSON path and approval token are supplied to the operator.
- [ ] Repeat offline hash/manifest/review checks and repeat the live SELECT-only APP schema/count/reference preflight immediately before execution.
- [ ] Confirm SMARTDISCOUNT/XEPDB1, all 18 exact APP tables, expected 31 FKs enabled/validated, indexes valid, sequences present, zero existing APP data/run/map, and preserved SDMS shop/user references.
- [ ] Confirm no code/config has switched the app from MOCK; do not switch modes during migration.
- [ ] Execute the reviewed runner once. Capture console log and RUN_ID. Stop on any error; do not delete/clean up unrelated rows.
- [ ] Verify every entity count, all FKs/associations, totals, payments, duplicate sale and receipt mapping, empty unsupported tables, and completed run/map record with `03_post_migration_verification.sql` plus runner checks.
- [ ] Run a second dry-run/retry only after confirming the first run completed and the source hash is identical; confirm it is a read-only no-op.
- [ ] Only after verified migration results, separately plan and approve backend API integration. Keep application mode MOCK until then.

## Blockers and next action

Blocked: no verified Oracle backup/isolated restore evidence is available; the current database account cannot inspect backup metadata; no separate production approval is attached to this turn. Also, the historical live schema inventory is dated 2026-12-11 and must be refreshed at execution time. The SQL loader and recovery path have not been exercised on an isolated Oracle restore.

Next action: ask the DBA to perform and document the backup plus isolated restore steps above. The next safe project command, while waiting, is `node scripts/migrate_mock_data_to_app.cjs` (plan-only; no Oracle connection or DML). Do not add `--execute`.
