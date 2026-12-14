# SDMS mock migration preflight — 2026-12-11

## Result

**APP preflight passed; data migration did not run.** The production INSERT gate remains blocked because verified restorable backup/restore-test evidence is unavailable to the current session. No `APP_MIGRATION_RUNS` row was created and no DML was issued.

## Source validation

- Current JSON SHA-256: `631dc95e93cec98241f0be10b7eee1f61e12bd2e3be1c387b4b6ed6a578bf4e5`
- Matches both the approved hash and the Phase A manifest.
- Counts: categories 20; customers 240; products 240; memberships 240; rule sets 1; rules 5; exclusions 0; sales 323; sale details 788; discount applications 253; payments 323; audit events 324; settings 1.
- Suppliers, stock movements, and notifications have no valid source rows and remain empty by design.
- Source relationship, detail ownership, sale totals, field lengths, and uniqueness checks passed. The sale review covers all 323 `clientTransactionId` values and maps the duplicate source IDs 201/202/203 to distinct targets while retaining all three duplicate receipt pairs.

## Live read-only Oracle preflight

Target: `SMARTDISCOUNT` / `xepdb1`.

- All 18 approved APP tables present; no extra APP tables.
- All 17 expected APP sequences present.
- 60 indexes; all valid.
- 234 constraints; all enabled and validated, including 31 foreign keys. FK targets are APP tables or preserved `SDMS_SHOPS` / `SDMS_USERS`.
- Every source shop exists and is active; both source cashier/audit users exist and are active. No shops, users, or roles will be inserted.
- Every APP table currently has zero rows. There are zero migration runs and zero ID-map rows, so this run has no pre-existing APP data to merge or overwrite.
- Existing `SDMS_CUSTOMERS` count is 5,943.
- The full read-only metadata snapshot is [`SDMS_PHASE_B_PREFLIGHT_2026-12-11.json`](SDMS_PHASE_B_PREFLIGHT_2026-12-11.json).

## Backup blocker and execution decision

Read-only queries to `V$DATABASE`, `V$BACKUP_SET`, and `V$RMAN_BACKUP_JOB_DETAILS` returned `ORA-00942` for this application account. This does not prove a backup is absent, but it means this session cannot verify one. No DBA restore-test evidence was present in the workspace, and the required isolated-restore test has not been evidenced. Per the prior execution gate, the migration runner was not invoked with `--execute`. No database records or objects were modified.

## Runner review updates

`scripts/migrate_mock_data_to_app.cjs` now cross-checks the approved manifest and sale review, source counts/references/totals/field lengths, actual APP columns/constraints/indexes/sequences, external shop/user references, current APP row state, and mapping state before starting a run. It commits and records progress by entity, includes entity-specific failure detail, validates mapped rows on retry, and verifies sales, detail links, discounts, payments, audit links, totals, duplicate receipts, final counts, and the 5,943 customer baseline before marking the run complete. Its completed-run retry path is a count-checked read-only no-op.

The runner passed `node --check` and offline plan-only validation. The separate live preflight tool ran SELECT-only. Neither script issued INSERT/UPDATE/DELETE/DDL in the current Oracle session.
