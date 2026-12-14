# SDMS Oracle SQL guide

This directory contains versioned SQL source, verification queries, deployment notes, and historical scripts. The live operational application uses the 18 `APP_*` tables. `SDMS_SHOPS`, users, and roles remain authoritative for shop and authentication. `APP_CUSTOMERS` and `APP_SALES` are the operational customer and sales sources.

## Folder map

| Folder | Purpose |
| --- | --- |
| `00_README_AND_DOCUMENTATION` | Object inventory, relationships, business rules, install notes |
| `01_SCHEMA_AND_CONSTRAINTS` | APP table/column, constraint, and index verification |
| `02_SEQUENCES_AND_IDENTITIES` | APP sequence inventory and verification |
| `03_FUNCTIONS` | Standalone business functions |
| `04_PROCEDURES` | Procedures and safe invocation examples |
| `05_PACKAGES` | Current APP package source map and compilation verification |
| `06_TRIGGERS` | Individually extracted live APP trigger DDL and verification |
| `07_CURSORS` | Read-only business cursor examples |
| `08_DISCOUNT_MANAGEMENT` | APP discount policy verification and notes |
| `09_MEMBERSHIP_MANAGEMENT` | APP membership verification and tier checks |
| `10_BUSINESS_RULES` | Approved business rules and validation |
| `11_STAGING_AND_DATA_CLEANUP` | Staging gates and reconciliation; no automatic cleanup |
| `12_REPORTING_AND_ANALYTICS` | APP reporting query examples and object verification |
| `13_TESTING_AND_VALIDATION` | Non-destructive validation scripts and tests |
| `14_DEPLOYMENT_AND_ROLLBACK` | Deployment gates and recovery procedures |
| `15_APP_MOCK_MIGRATION` | Historical mock migration source; do not rerun |
| `16_APP_OPERATIONAL` | Current APP operational DDL and API source |
| `17_APP_PLSQL` | APP PL/SQL deployment master and support units |
| `18_APP_TRIGGERS` | Original combined trigger source retained for provenance |
| `99_ARCHIVE` | Superseded SQL; not part of deployment order |

## Execution order

The live schema is already provisioned and contains operational records. Do not replay installation, migration, or trigger DDL against it. For review, connect SQL Developer to `SMARTDISCOUNT` on `XEPDB1` and open/run these read-only scripts in order with **F5 (Run Script)**:

1. `01_SCHEMA_AND_CONSTRAINTS/01_verify_app_table_columns.sql`
2. `01_SCHEMA_AND_CONSTRAINTS/02_verify_app_constraints.sql`
3. `01_SCHEMA_AND_CONSTRAINTS/03_verify_app_index_status.sql`
4. `02_SEQUENCES_AND_IDENTITIES/01_app_sequence_inventory.sql`
5. `02_SEQUENCES_AND_IDENTITIES/02_verify_app_sequence_coverage.sql`
6. `06_TRIGGERS/06_verify_trigger_inventory.sql`
7. `17_APP_PLSQL/12_verify_app_plsql.sql`

For a new isolated database only, review `00_README_AND_DOCUMENTATION/execution_order.md`, verify backup/restore and dependencies with the DBA, then follow the deployment master and recovery gate in `14_DEPLOYMENT_AND_ROLLBACK`. Oracle DDL commits implicitly; stop at the first error. `99_ARCHIVE` is never deployment input. In SQL Developer, open a read-only verification script, confirm it contains metadata/SELECT statements, select the intended connection, and use **Run Script (F5)**. Do not run install, migration, cleanup, or rollback scripts against production without a separately approved change window.

The five individual trigger exports in `06_TRIGGERS` were read from Oracle metadata and match the definitions in `18_APP_TRIGGERS/01_app_triggers.sql`.
