# Phase A migration execution script review

## Prepared artifacts

- DDL: `database/sql/15_APP_MOCK_MIGRATION/01_app_schema.sql`
- Migration runner: `scripts/migrate_mock_data_to_app.cjs`
- Read-only postflight SQL: `database/sql/15_APP_MOCK_MIGRATION/03_post_migration_verification.sql`
- Sale/child association review: `docs/SDMS_PHASE_A_SALE_ID_REVIEW_2026-12-11.json`
- Backup status: `docs/SDMS_PHASE_A_BACKUP_EVIDENCE_2026-12-11.md`
- Eighteen-table reconciliation: `docs/SDMS_REQUESTED_APP_TABLE_RECONCILIATION.md`

The runner defaults to plan-only. Its `--execute` production branch requires a DBA evidence JSON attesting successful restore testing and the separate `--production-approval APPROVED_SMARTDISCOUNT_MOCK_MIGRATION` gate, binds execution to the reviewed SHA-256, checks target SMARTDISCOUNT/xepdb1 and all 18 required APP tables, checks `SDMS_CUSTOMERS` is 5,943 before and after, and records run state. An isolated-clone test mode instead requires evidence tagged `ISOLATED_RESTORE_TEST` and exact database/PDB/service matches. It also verifies suppliers, stock movements, and notifications are empty before and after import because no valid source records exist. It persists each supported entity and its source-ID map within the same Oracle transaction, committing at entity boundaries; expected map count is 2,758. A repeat uses stable source keys and existing maps; a completed source hash is a no-op. Errors roll back the current entity and mark the run failed for inspection/resume. It does not write to SDMS tables.

The loader preserves the source IDs for unique source entities. Sale IDs are based on the unique client transaction mapping; for each duplicated source ID, the lexicographically first transaction retains that ID and the other receives 321/322/323. Detail ownership comes from each sale’s explicit `detailIds`; discounts resolve by source sale ID + customer + membership + seed flag; sale audit events resolve by source sale ID + actor + seed flag. The runner stops on ambiguous association. Payment IDs equal the mapped sale IDs, with one payment row per source sale.

## Recovery procedure

1. Stop immediately on any Oracle error; retain full console output and the run ID.
2. Inspect `APP_MIGRATION_RUNS` and `APP_MIGRATION_ID_MAP` read-only. Do not drop/truncate APP tables and do not touch SDMS objects.
3. If a failure occurred during one entity, the runner rolls that entity back. Prior committed entities remain mapped and are skipped on retry. Resolve the cause, confirm the source hash is unchanged, then rerun with the same DBA evidence. A crash may leave a run in `STARTED`; inspect row counts/maps before resuming.
4. If data is inconsistent or the source/schema differs, do not auto-delete. Prepare a reviewed cleanup limited to rows reached through the affected run’s ID map, in reverse FK order, after the operator approves that recovery. Preserve all other APP and SDMS rows.
5. Oracle DDL auto-commits. If DDL stops partway, do not blindly rerun or drop objects. Inventory all APP objects, classify exact matches/missing/conflicts, and prepare a reviewed continuation. Database restore is a DBA-directed disaster-recovery action, not this script’s normal rollback.

## SQL Developer execution steps (after all gates)

1. Obtain documented restorable backup evidence, complete the isolated restored-clone test, and receive separate explicit production execution approval. Until those gates pass, do not connect for schema writes.
2. In SQL Developer, open the saved `SMARTDISCOUNT` connection configured for service `XEPDB1`. In a worksheet, run this read-only target check first and confirm the result is exactly `SMARTDISCOUNT` / `xepdb1`:

   ```sql
   SELECT SYS_CONTEXT('USERENV','CURRENT_SCHEMA') CURRENT_SCHEMA,
          SYS_CONTEXT('USERENV','SERVICE_NAME') SERVICE_NAME
   FROM DUAL;
   ```

3. Open `database/sql/15_APP_MOCK_MIGRATION/01_app_schema.sql` in that connection and choose **Run Script (F5)**. Do not use Run Statement (Ctrl+Enter); the file contains SQL*Plus script commands (`SET`, `WHENEVER`, and `PROMPT`). Save the complete Script Output and stop on any error.
4. Open `database/sql/15_APP_MOCK_MIGRATION/02_verify_app_schema.sql` and use **Run Script (F5)**. Confirm all 18 tables and 17 sequences are present, constraints are enabled/validated, indexes are valid, and every FK target is either an intended APP table or `SDMS_SHOPS`/`SDMS_USERS`.
5. Capture a fresh post-DDL inventory and compare existing SDMS object definitions and counts to the pre-DDL baseline. This DDL creates no data and does not import mock data. Do not run the data loader in this phase.

Because Oracle commits DDL implicitly, a partial failure is not automatically rolled back. Stop and inventory the result before any continuation; never rerun blindly.

## Review status and limitations

The Node runner passed `node --check` and its default plan-only mode; the printed hash and expected counts matched the reviewed snapshot. A fresh read-only Oracle inventory reached `SMARTDISCOUNT` / `xepdb1` and confirmed zero APP objects, 5,943 `SDMS_CUSTOMERS` rows, and enabled/validated parent keys on `SDMS_SHOPS.SHOP_ID` and `SDMS_USERS.USER_ID`. No migration writes were attempted. The workstation has a running Oracle XE service and `sqlplus`, but no isolated restored clone or restore evidence was found; the available local service is not being treated as a safe test target. The DDL and loader have not been executed or syntax-validated on a restored Oracle test database. The DDL is not transactional, and Oracle restoration remains unverified. The runner does not create rule-exclusion rows because the source contains zero; it does not fabricate stock movements, suppliers, or notifications. Before execution approval, the DDL and loader must be exercised in an isolated restorable copy, reviewed against the final source file, and updated if any field length, Oracle-version feature, constraint, or route DTO differs. No production schema or rows were changed during preparation.

## Phase B live preflight update

On 2026-12-11 a later SELECT-only check confirmed the 18 APP tables now exist, all are empty, all 17 expected sequences exist, all 60 indexes are valid, and all 234 constraints (including 31 FKs) are enabled and validated. It also confirmed no migration runs/maps, four active source shops, two active source actor users, and 5,943 existing `SDMS_CUSTOMERS` rows. The approved mock hash still matches. However, `V$DATABASE`, `V$BACKUP_SET`, and `V$RMAN_BACKUP_JOB_DETAILS` remain inaccessible with `ORA-00942`, and no restorable-backup or isolated-restore evidence was supplied. The Phase B DML gate therefore remains closed. Full results are in [`SDMS_PHASE_B_MIGRATION_PREFLIGHT_2026-12-11.md`](SDMS_PHASE_B_MIGRATION_PREFLIGHT_2026-12-11.md) and [`SDMS_PHASE_B_PREFLIGHT_2026-12-11.json`](SDMS_PHASE_B_PREFLIGHT_2026-12-11.json).
