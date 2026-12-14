# SDMS Phase B run 1 resume review

## Proposed runner changes

1. In `scripts/migrate_mock_data_to_app.cjs`, normalize a missing/null sale `discountPercent` to numeric zero only when `Number(discountAmount) === 0`; otherwise source validation fails before opening a write transaction. `discountType` remains null where source has no value.
2. Apply the same conditional zero-percent normalization to sale details because their actual `DISCOUNT_PERCENT` column is also NOT NULL. The source has 168 such details and every one has zero discount amount; no discount amount or type is created.
3. Validate all source-required fields, numeric values, dates, percentage ranges, child rule references, sale/detail ownership, and source totals offline before Oracle connection. No missing non-discount required sale, payment, discount, audit, or setting field is accepted.
4. Require `--resume-run-id 1` in production execute mode and verify the approved hash resolves to existing RUN_ID 1. If it does not, stop instead of inserting a new run. Existing `APP_MIGRATION_ID_MAP` records continue to drive retry: mapped rows are fetched and compared column-by-column, and only unmapped rows are inserted. Entity data and map rows share a transaction; a failed entity transaction rolls back as a unit.
5. The live preflight recognizes only the reviewed partial state: the six completed parent entities, 746 matching ID-map rows, RUN_ID 1 FAILED on the recorded sales error, and zero sales/child rows.

No DML was run while preparing this review. The application remains in MOCK mode. The runner and preflight contain no `SDMS_CUSTOMERS` reference.

## Validation results

- Current source SHA-256: `631dc95e93cec98241f0be10b7eee1f61e12bd2e3be1c387b4b6ed6a578bf4e5`; matches the approved hash and manifest.
- Missing sale percentages: 70; all 70 have source discount amount zero. Missing sale discount types: 70; these remain NULL because the target column is nullable.
- Missing sale-detail percentages: 168; all 168 have source discount amount zero. No nonzero-discount record is missing its percentage.
- Offline loader `node --check` passed. Plan-only run passed all current source count, mapping, reference, detail, and totals checks.
- Fresh live SELECT-only resume preflight passed on `SMARTDISCOUNT`/`XEPDB1`: 18 tables, 31 enabled/validated FKs, 60 valid indexes, 17 sequences, active source shops/users, and the precise partial state below.
- Actual `APP_SALES.DISCOUNT_PERCENT` metadata: `NUMBER(7,4) NOT NULL DEFAULT 0`. Other required columns for pending entities were inspected. The loader supplies all required source-backed fields; generated target IDs/seed flags and the existing run ID are deterministic migration metadata.

| Table | Current rows | Expected final rows |
|---|---:|---:|
| APP_CATEGORIES | 20 | 20 |
| APP_CUSTOMERS | 240 | 240 |
| APP_PRODUCTS | 240 | 240 |
| APP_MEMBERSHIPS | 240 | 240 |
| APP_DISCOUNT_RULE_SETS | 1 | 1 |
| APP_DISCOUNT_RULES | 5 | 5 |
| APP_SALES | 0 | 323 |
| APP_SALE_DETAILS | 0 | 788 |
| APP_DISCOUNT_APPLICATIONS | 0 | 253 |
| APP_PAYMENTS | 0 | 323 |
| APP_AUDIT_LOG | 0 | 324 |
| APP_SYSTEM_SETTINGS | 0 | 1 |
| APP_SUPPLIERS / APP_STOCK_MOVEMENTS / APP_NOTIFICATIONS | 0 | 0 |
| APP_MIGRATION_RUNS | 1 (RUN_ID 1, FAILED) | 1 (RUN_ID 1, COMPLETED) |
| APP_MIGRATION_ID_MAP | 746 | 2,758 |

The current detailed live metadata and resume gate are in `SDMS_PHASE_B_RESUME_PREFLIGHT_2026-12-11.json`; the offline plan output is in `SDMS_PHASE_B_RESUME_PLAN_2026-12-11.json`.

## Execution hold point

The corrected mapping and all offline/live preflight checks are prepared and passing. Per the request to show the proposed changes and validation results before further Oracle DML, execution has not resumed. After review/approval, the exact command is:

```powershell
node scripts/migrate_mock_data_to_app.cjs --execute --resume-run-id 1 --accept-backup-risk OWNER_EXPLICITLY_AUTHORIZED --production-approval APPROVED_SMARTDISCOUNT_MOCK_MIGRATION
```

This command is constrained to existing run 1. The runner must first validate mapped parent rows against their source values, continue in dependency order, and stop on any mismatch or Oracle error. A successful completion still requires post-load verification and a no-duplicate retry check; no application mode switch is included.
