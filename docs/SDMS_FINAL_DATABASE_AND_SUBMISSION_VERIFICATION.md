# SDMS Final Database and Submission Verification

**Checked:** 12 December 2026 (Africa/Johannesburg)  
**Oracle target:** `SMARTDISCOUNT` / `XEPDB1`  
**Mode:** read-only database inventory, except the reversible `APP_CUSTOMERS.PHONE` correction described below. No migration or schema DDL was executed.

## Result summary

- Reorganized `database/sql` without discarding source. Every SQL folder, including the nested archive, now contains at least three meaningful files. SQL scripts have unique two-digit ordering prefixes within each folder. Historical SDMS operational DDL/packages were moved into `99_ARCHIVE/legacy_sdms`; current APP objects remain in their APP folders.
- Oracle owns five APP triggers. All five are enabled, valid, and have zero compiler errors. Each has an individual `DBMS_METADATA.GET_DDL` export, and all five exports match the existing combined APP trigger source.
- `APP_CUSTOMERS` has 240 rows and 240 unique IDs. The phone correction updated 143 rows; current phone audit has zero NULL, blank, “Pending verification”, or invalid actual country-format values.
- The live database has exactly the expected 18 APP tables, 31 enabled/validated APP foreign keys, 61 valid APP indexes, and 17 APP sequences. Migration run 1 remains `COMPLETED` with 2,758 ID mappings.
- Node tests, Oracle role/API checks, rollback integration checks, and the Vite build passed. The Oracle account still has one invalid legacy package body. A fresh Electron installer and clean-Windows install were not verified.

## SQL folder inventory

Counts below are direct files in each directory. `99_ARCHIVE/legacy_sdms` is listed separately. All SQL file ordering prefixes are unique within their folder.

| Folder | Files | Inventory |
| --- | ---: | --- |
| `00_README_AND_DOCUMENTATION` | 8 | `01_install_app_plsql.sql`, `02_install_independent_foundation.sql`, `business_rules_reference.md`, `database_object_inventory.md`, `database_relationships.md`, `execution_order.md`, `README.md`, `test_results.md` |
| `01_SCHEMA_AND_CONSTRAINTS` | 4 | `01_verify_app_table_columns.sql`, `02_schema_source_map.md`, `02_verify_app_constraints.sql`, `03_verify_app_index_status.sql` |
| `02_SEQUENCES_AND_IDENTITIES` | 3 | `01_app_sequence_inventory.sql`, `02_verify_app_sequence_coverage.sql`, `03_sequence_usage_notes.md` |
| `03_FUNCTIONS` | 5 | `01_fn_approved_membership_rate.sql`, `02_fn_calculate_discount_amount.sql`, `03_fn_calculate_final_total.sql`, `04_fn_completed_membership_months.sql`, `05_fn_is_membership_active.sql` |
| `04_PROCEDURES` | 3 | `01_verify_procedure_status.sql`, `02_procedure_invocation_safety.md`, `README.md` |
| `05_PACKAGES` | 3 | `01_app_package_source_map.md`, `03_verify_package_compilation.sql`, `README.md` |
| `06_TRIGGERS` | 9 | `00_trigger_inventory.md`, `01_app_trg_customers_updated_at.sql`, `02_app_trg_discount_application_validate.sql`, `03_app_trg_products_updated_at.sql`, `04_app_trg_sale_detail_validate.sql`, `05_app_trg_stock_movement_validate.sql`, `06_verify_trigger_inventory.sql`, `07_trigger_recovery.md`, `trigger_policy.md` |
| `07_CURSORS` | 3 | `01_customer_sales_summary_cursor.sql`, `02_cursor_examples.md`, `README.md` |
| `08_DISCOUNT_MANAGEMENT` | 3 | `01_verify_app_discount_rule_sets.sql`, `02_discount_policy_notes.md`, `README.md` |
| `09_MEMBERSHIP_MANAGEMENT` | 3 | `02_verify_app_membership_records.sql`, `03_verify_membership_discount_tiers.sql`, `README.md` |
| `10_BUSINESS_RULES` | 3 | `01_verify_membership_rule_policy.sql`, `02_membership_month_calculation_notes.md`, `business_rules_reference.md` |
| `11_STAGING_AND_DATA_CLEANUP` | 5 | `01_pkg_sdms_staging_body.sql`, `02_pkg_sdms_staging_spec.sql`, `03_pr_validate_staging_data.sql`, `04_reconcile_staging_destinations.sql`, `staging_cleanup_gate.md` |
| `12_REPORTING_AND_ANALYTICS` | 4 | `01_query_app_sales_by_shop.sql`, `02_reporting_view_examples.md`, `03_verify_reporting_objects.sql`, `README.md` |
| `13_TESTING_AND_VALIDATION` | 7 | `01_test_independent_functions.sql`, `02_test_membership_write_rollback.sql`, `03_test_operational_packages.sql`, `04_test_sale_transaction_rollback.sql`, `05_test_staging_validation.sql`, `06_validate_frontend_operational_data.sql`, `test_operational_sale_rollback.md` |
| `14_DEPLOYMENT_AND_ROLLBACK` | 6 | `01_install_sdms_plsql.sql` (blocked legacy wrapper), `02_PKG_SDMS_SALES_existing_body_2026-12-11.sql`, `03_verify_installation.sql`, `oracle_sales_blocker_review_2026-12-11.md`, `phase1_reconciliation_2026-12-11.md`, `rollback_guide.md` |
| `15_APP_MOCK_MIGRATION` | 3 | `01_app_schema.sql`, `02_verify_app_schema.sql`, `03_post_migration_verification.sql` |
| `16_APP_OPERATIONAL` | 5 | `01_app_fn_completed_months.sql`, `02_app_pkg_sales_spec.sql`, `03_app_pkg_sales_body.sql`, `04_install_app_operational_objects.sql`, `05_verify_app_operational_objects.sql` |
| `17_APP_PLSQL` | 18 | `00_README.md`, `01_app_fn_membership_discount.sql`, `02_app_fn_discount_amount.sql`, `03_app_fn_final_sale_total.sql`, `04_app_fn_sale_subtotal.sql`, `05_app_fn_product_stock.sql`, `06_app_fn_membership_eligible.sql`, `07_app_pkg_rules_spec.sql`, `08_app_pkg_rules_body.sql`, `09_app_pkg_operations_spec.sql`, `10_app_pkg_operations_body.sql`, `11_app_views.sql`, `12_verify_app_plsql.sql`, `13_install_app_plsql.sql`, `14_test_app_functions.sql`, `15_test_app_operations_rollback.sql`, `16_app_pkg_maintenance_spec.sql`, `17_app_pkg_maintenance_body.sql` |
| `18_APP_TRIGGERS` | 3 | `01_app_triggers.sql`, `02_verify_app_triggers.sql`, `03_trigger_rollback_notes.md` |
| `99_ARCHIVE` | 3 | `00_archive_index.md`, `01_archive_safety.md`, `README.md` |
| `99_ARCHIVE/legacy_sdms` | 15 | `01_create_operational_tables_continuation.sql`, `02_install_sdms_plsql_legacy_2026-12-12.sql`, `03_frontend_fields_v2.sql`, `04_verify_sdms_sequences.sql`, `05_pkg_sdms_sales_body.sql`, `06_pkg_sdms_sales_spec.sql`, `07_fn_get_membership_discount.sql`, `08_pkg_sdms_discount_body.sql`, `09_pkg_sdms_discount_spec.sql`, `10_pkg_sdms_membership_body.sql`, `11_pkg_sdms_membership_spec.sql`, `12_pkg_sdms_reports_body.sql`, `13_pkg_sdms_reports_spec.sql`, `legacy_status.md`, `README.md` |

The current APP table DDL remains in `15_APP_MOCK_MIGRATION/01_app_schema.sql`; APP functions, packages, and views are in `16_APP_OPERATIONAL` and `17_APP_PLSQL`. Old SDMS operational packages and schema scripts remain available only for historical comparison. The APP application continues to use `APP_CUSTOMERS`, `APP_SALES`, and the existing `SDMS_SHOPS`/`SDMS_USERS`/`SDMS_ROLES` references.

## Oracle triggers

The read-only extraction was run against `SMARTDISCOUNT.XEPDB1` using `DBMS_METADATA.GET_DDL`. Oracle returned exactly five triggers:

| Trigger | Table and event | Oracle status | Individual source |
| --- | --- | --- | --- |
| `APP_TRG_CUSTOMERS_UPDATED_AT` | `APP_CUSTOMERS`, BEFORE UPDATE | ENABLED, VALID, 0 errors | `database/sql/06_TRIGGERS/01_app_trg_customers_updated_at.sql` |
| `APP_TRG_DISCOUNT_APPLICATION_VALIDATE` | `APP_DISCOUNT_APPLICATIONS`, BEFORE INSERT OR UPDATE | ENABLED, VALID, 0 errors | `database/sql/06_TRIGGERS/02_app_trg_discount_application_validate.sql` |
| `APP_TRG_PRODUCTS_UPDATED_AT` | `APP_PRODUCTS`, BEFORE UPDATE | ENABLED, VALID, 0 errors | `database/sql/06_TRIGGERS/03_app_trg_products_updated_at.sql` |
| `APP_TRG_SALE_DETAIL_VALIDATE` | `APP_SALE_DETAILS`, BEFORE INSERT OR UPDATE | ENABLED, VALID, 0 errors | `database/sql/06_TRIGGERS/04_app_trg_sale_detail_validate.sql` |
| `APP_TRG_STOCK_MOVEMENT_VALIDATE` | `APP_STOCK_MOVEMENTS`, BEFORE INSERT OR UPDATE | ENABLED, VALID, 0 errors | `database/sql/06_TRIGGERS/05_app_trg_stock_movement_validate.sql` |

The extraction utility reported all five existing combined-source definitions match Oracle. No trigger was installed, replaced, disabled, or enabled during this check. Verification: `database/sql/06_TRIGGERS/06_verify_trigger_inventory.sql`.

## APP database verification

Oracle returned exactly 18 expected APP tables, no missing or unexpected APP tables, and these row counts:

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

Constraint counts: 18 primary keys, 31 foreign keys, 172 check constraints, and 13 unique constraints; all are enabled and validated. All 61 APP indexes are valid, 17 APP sequences exist, and all five APP views are valid. Oracle validation of the foreign keys confirmed existing rows satisfy the defined references. The active global membership tiers read from Oracle were 0-5 months: 0%; 6-11: 1%; 12-23: 2%; 24-35: 3%; and 36+: 4%.

Oracle PL/SQL inventory: 11 valid functions (`APP_FN_COMPLETED_MONTHS`, `APP_FN_DISCOUNT_AMOUNT`, `APP_FN_FINAL_SALE_TOTAL`, `APP_FN_MEMBERSHIP_DISCOUNT`, `APP_FN_MEMBERSHIP_ELIGIBLE`, `APP_FN_PRODUCT_STOCK`, `APP_FN_SALE_SUBTOTAL`, `FN_APPROVED_MEMBERSHIP_RATE`, `FN_CALCULATE_DISCOUNT_AMOUNT`, `FN_CALCULATE_FINAL_TOTAL`, `FN_COMPLETED_MEMBERSHIP_MONTHS`); five valid package specifications (`APP_PKG_MAINTENANCE`, `APP_PKG_OPERATIONS`, `APP_PKG_RULES`, `APP_PKG_SALES`, `PKG_SDMS_STAGING`); five valid package bodies (`APP_PKG_MAINTENANCE`, `APP_PKG_OPERATIONS`, `APP_PKG_RULES`, `APP_PKG_SALES`, `PKG_SDMS_STAGING`) plus the invalid legacy body described below; and one valid procedure, `PR_VALIDATE_STAGING_DATA`. Current APP views are `APP_V_LOW_STOCK`, `APP_V_MEMBERSHIP_DISTRIBUTION`, `APP_V_MONTHLY_SALES`, `APP_V_SALES_BY_SHOP`, and `APP_V_SALE_RECEIPT`. `07_CURSORS/01_customer_sales_summary_cursor.sql` is a read-only teaching example; Oracle does not expose standalone cursors as schema objects.

Migration history was not altered: run `1` is `COMPLETED`; 2,758 ID-map rows remain. Stock movements remain at 8; no historical movement was invented. No migration was rerun.

### Preserved legacy compiler issue

Oracle still reports one invalid legacy `PACKAGE BODY PKG_SDMS_SALES`:

- `PLS-00201`: identifier `PKG_SDMS_SALES` must be declared.
- `PLS-00304`: cannot compile the body without its specification.
- Compilation unit analysis terminated.

This orphan body was not dropped, recreated, or otherwise changed. Current sale execution uses APP package logic. The orphan remains an unresolved database cleanup/academic explanation item.

## Customer phone correction

Before-values were saved and the update was committed in a single Oracle transaction. The exact backup is `data/sdms-customer-phone-backup-2026-12-12T16-42-18-149Z-3ee8f727.json`; `.gitignore` excludes this file pattern. The reversible command, if restoration is necessary and the optimistic guards still match, is:

```powershell
node scripts\standardize_app_customer_phone_placeholders.cjs --rollback data\sdms-customer-phone-backup-2026-12-12T16-42-18-149Z-3ee8f727.json
```

Results: 143 rows updated; 12 were fictional numbers from the officially designated France and Germany ranges (6 each), and 131 were clearly labelled `DEMO-PHONE-NOT-ASSIGNED-<ISO>-<CUSTOMER_ID>` placeholders. These placeholders are not telephone numbers and are not marked verified. Sources for those two fictional ranges: [ARCEP numbering plan](https://www.arcep.fr/uploads/tx_gspublication/consultation-plan-de-numerotation-2025_Annexe-1-modifiee-diff-officiel.pdf) and [Bundesnetzagentur drama-number ranges](https://www.bundesnetzagentur.de/DE/Fachthemen/Telekommunikation/Nummerierung/DramaNumbers/artikel.html). Other countries with no established official test range use the explicit non-phone marker instead of an invented number.

Post-update audit: 240 rows, 240 unique customer IDs, 0 NULL, 0 blank, 0 “Pending verification”, 109 country-valid E.164 phone numbers, 131 validated placeholders, and 0 invalid actual phone numbers. At transaction commit, the update changed only `APP_CUSTOMERS.PHONE`; the enabled `APP_TRG_CUSTOMERS_UPDATED_AT` trigger advanced `UPDATED_AT` for the touched rows, and customer IDs, names, emails, row count, and relationship snapshots matched the pre-update values. A repeat read-only preflight planned 0 changes.

A later read-only audit found the sales/customer link distribution had changed since that backup: non-NULL customer associations are now 301 versus 300 at backup time, and discount-application/customer associations are 261 versus 260; group counts and total APP table row counts are unchanged. The cause is not established. The rollback guard therefore now refuses the phone rollback. I did not attempt rollback or modify sales/discount records. The phone values remain as committed and verified; the later relationship delta is an unresolved live-data integrity blocker that needs review before submission sign-off.

## Application tests and build

- `node --test tests\*.test.cjs`: **61 passed, 0 failed**.
- `node scripts\test_app_auth_roles_http.cjs`: **33 HTTP/authorization checks passed** against live Oracle-backed APIs. Covered Central Admin, Shop Manager and Cashier routes, shop restriction, cross-role denials, APP reports, and Oracle-backed chatbot queries. No database writes. Password-based login was not tested by this harness.
- `node scripts\test_app_plsql.cjs`: passed; APP functions, tier boundaries, shop policy override/fallback, write procedures, authorization, and rollback/count/stock restoration verified; test writes were not committed.
- `node scripts\test_app_sales_rollback.cjs`: passed; sale retry returned the same transaction, sale/detail/payment/audit/movement associations were verified, and all test DML was rolled back.
- `npm.cmd run build`: **passed**. Vite emitted its existing warning for a minified JavaScript chunk over 500 kB.
- `node scripts\final_sql_submission_audit.cjs`: passed as read-only Oracle audit.
- `node scripts\export_smartdiscount_triggers.cjs`: passed; five of five trigger source definitions match Oracle.
- Source mojibake scan: no matching malformed UTF-8 sequences remained in project source/docs/SQL (generated dependencies and cached/release trees excluded).

Not verified here: password entry with real Central Admin/Manager/Cashier credentials, Ollama general-question service availability, packaged Electron installer generation, shortcut installation/reopen behavior, and a separate clean Windows machine. The known Windows `winCodeSign` symbolic-link permission blocker remains; no security setting was changed and no stale installer was rebuilt or distributed.

## Git readiness and release blockers

The project directory has no `.git` directory, so tracked/staged-file status and prior Git history cannot be inspected. `.env` exists locally and is covered by `.gitignore` rules (`.env`, `.env.*`, with `.env.example` allowed), but its non-tracking cannot be proven without repository metadata. Initialize a repository only after reviewing the ignore rules and credential hygiene; do not publish it as part of this task.

The project is substantially verified but **not yet fully submission/release-ready**. Remaining blockers are the unexplained post-update sales/customer association delta, the legacy invalid Oracle package body, the Windows installer symlink permission/build issue, absent Git metadata/history review, and untested packaged/clean-machine login and Ollama deployment. No Oracle installer DDL, migration DML, Git push, or distribution was performed as part of finalization.

## Read-only SQL Developer execution order

Connect SQL Developer to `SMARTDISCOUNT` on `XEPDB1`; open each listed script and use **F5 (Run Script)**. Do not execute any install or migration file on this live schema.

1. `database/sql/01_SCHEMA_AND_CONSTRAINTS/01_verify_app_table_columns.sql`
2. `database/sql/01_SCHEMA_AND_CONSTRAINTS/02_verify_app_constraints.sql`
3. `database/sql/01_SCHEMA_AND_CONSTRAINTS/03_verify_app_index_status.sql`
4. `database/sql/02_SEQUENCES_AND_IDENTITIES/01_app_sequence_inventory.sql`
5. `database/sql/02_SEQUENCES_AND_IDENTITIES/02_verify_app_sequence_coverage.sql`
6. `database/sql/06_TRIGGERS/06_verify_trigger_inventory.sql`
7. `database/sql/17_APP_PLSQL/12_verify_app_plsql.sql`

For a separate new database, read `database/sql/00_README_AND_DOCUMENTATION/execution_order.md` and the deployment/recovery plan first; verify backup and restore requirements before any DDL.
