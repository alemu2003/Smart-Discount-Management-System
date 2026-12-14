# SDMS Phase B execution attempt — stopped on Oracle error

## Authorization and target

The owner explicitly authorized proceeding without the previously required backup/isolated restore evidence and accepted that risk. The runner was invoked with `--execute --accept-backup-risk OWNER_EXPLICITLY_AUTHORIZED --production-approval APPROVED_SMARTDISCOUNT_MOCK_MIGRATION` against SMARTDISCOUNT / XEPDB1. The runner printed its warning that verified backup/restore evidence was absent.

## Preflight immediately before execution

The read-only live preflight captured in `SDMS_PHASE_B_LIVE_PREFLIGHT_2026-12-11.json` passed: source SHA matches approved hash; all 18 expected APP tables exist with no extra APP tables; all tables were empty; 31 FKs were enabled/validated; 60 indexes were valid; 17 sequences existed; source shops 6, 21, 22, 23 and actor users 41, 42 existed and were active; and there were no prior runs or maps. The preflight does not query SDMS_CUSTOMERS.

## Actual execution result

Migration stopped in the SALES entity on Oracle `ORA-01400: cannot insert NULL into SMARTDISCOUNT.APP_SALES.DISCOUNT_PERCENT`. Run ID: **1**. The run is recorded as **FAILED** with that error in `APP_MIGRATION_RUNS.ERROR_SUMMARY`.

Entity transactions committed before the failure:

| Entity | Rows committed | Map rows committed |
|---|---:|---:|
| APP_CATEGORIES | 20 | 20 |
| APP_CUSTOMERS | 240 | 240 |
| APP_PRODUCTS | 240 | 240 |
| APP_MEMBERSHIPS | 240 | 240 |
| APP_DISCOUNT_RULE_SETS | 1 | 1 |
| APP_DISCOUNT_RULES | 5 | 5 |
| **Total before failure** | **746** | **746** |

The entire SALES entity transaction was rolled back: zero sales and zero SALE ID maps were committed. All later entities were not attempted, including sale details, discount applications, payments, audit rows, and settings. APP_SUPPLIERS, APP_STOCK_MOVEMENTS, and APP_NOTIFICATIONS remain empty. The run row and its failure information are present; the overall ID map has 746 rows for RUN_ID 1.

These figures were confirmed by the SELECT-only post-failure inventory `SDMS_PHASE_B_POSTFAIL_PREFLIGHT_2026-12-11.json`. The runner stops after the Oracle error. No retry, cleanup, delete, truncate, or other SQL write followed. No SDMS table/object was modified by the migration.

## Failure diagnosis

The current mock JSON has 70 sales whose `discountPercent` is null/absent (and whose `discountType` is also null/absent); those sales have zero discount amount. The runner binds `discountPercent` as SQL NULL. Since APP_SALES.DISCOUNT_PERCENT is NOT NULL, Oracle rejects the first such row and rolls back the SALES entity transaction. A corrected loader must explicitly map a missing sale discount percentage to numeric zero, preserving the source's zero-discount meaning, and rerun the offline and database preflights before any retry. The existing run and 746 committed parent rows must be resumed through RUN_ID 1 and its ID maps; do not delete or recreate them.

## Current state and remaining work

- Migration is incomplete; do not switch the application from MOCK mode.
- Run 1 is FAILED and resumable only after reviewing and correcting the runner. Verify previously mapped rows against source before resume; do not start a new run.
- Correct the null-to-zero sale percentage mapping, then validate all remaining NOT NULL source-to-column mappings offline before retry.
- Run the full live preflight again. Confirm only the known 746 mapped parent rows exist, no conflicting or unmapped rows exist, and run 1 has its expected partial maps.
- Retry with the same approved source hash and the same explicit risk/production approval flags. Stop again on any error.
- On completion, verify all target counts, map count 2,758, FK/orphan checks, sale detail/payment/discount/audit associations, totals, sale ID/receipt duplicates, run status, and a no-duplicate retry. Keep MOCK mode until a separate backend integration approval.
