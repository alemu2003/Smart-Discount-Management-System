# SDMS Oracle reconciliation — 2026-12-11

## Scope and safety

Read-only inspection of the live `SMARTDISCOUNT` schema on Oracle 21c XE (`XEPDB1`), the application SQL usage, and all 43 files under `database/sql/`. No database DDL/DML, staging cleanup, operational inserts, user/role updates, or package removal/replacement was performed. Existing project SQL and the dated sales-body archive were preserved.

## Live schema

The latest dictionary inventory contains 25 tables, 30 indexes, 5 sequences, 4 functions, 1 procedure, 1 package specification, and 2 package bodies. Existing `SDMS_SHOPS`, `SDMS_ROLES`, `SDMS_USERS`, and `SDMS_CUSTOMERS` are present and valid. The customer table has its expected eight columns, primary key, status check, sequence default, and name/phone indexes. No repairs to these four tables are proposed. The four active shops and their existing users/assignments were verified; no identity or assignment changes are included.

The following nine approved operational tables are absent: `SDMS_MEMBERSHIPS`, `SDMS_PRODUCT_CATALOG`, `SDMS_DISCOUNT_RULE_SETS`, `SDMS_DISCOUNT_RULES`, `SDMS_DISCOUNT_RULE_EXCLUSIONS`, `SDMS_SALES`, `SDMS_SALE_DETAILS`, `SDMS_AUDIT_LOG`, and `SDMS_SYSTEM_SETTINGS`. Their parent references to existing shops, users, customers, and historical product descriptions are expressed in the prepared continuation migration. Historical Dunnhumby/retail and staging tables are separate and are not migration targets. No notification table exists in the approved table list.

## Customer count lineage

The live count is 5,943 (`CUSTOMER_ID` 1 through 5,943), created from 2026-12-10 18:36:25 UTC through 2026-12-11 07:46:54 UTC. The source trail in `docs/SDMS_CUSTOMERS_CREATION_AND_VERIFICATION.md` documents a user-approved import of 5,942 distinct public UCI Online Retail II customer identifiers as inactive, followed by an approved update of those same rows with explicitly generated demo names and placeholder contacts.

Fresh aggregate queries establish:

| ID range/status | Rows | Evidence |
|---|---:|---|
| 1–5,942, INACTIVE | 5,940 | `.invalid` demo email and placeholder phone on all; no DOB |
| 1–5,942, ACTIVE | 2 | Both have an `UPDATED_AT`; placeholder contacts remain. One DOB is now present in this active subset. |
| 5,943, ACTIVE | 1 | Created 2026-12-11 07:46:54.974 UTC; `UPDATED_AT` is NULL; DOB is present; no demo placeholder phone or `.invalid` email. |

Therefore the documented import explains exactly the first 5,942 customer IDs. The extra customer is ID 5,943. Two imported demo rows later became active, and one of those now has a DOB. The customer table has no audit columns identifying the actor or operation, and no operational audit table exists, so Oracle cannot establish who created ID 5,943 or who activated/edited the other two. The evidence identifies the row and state deltas, not their human/source attribution. No personal values were selected for this report.

## `PKG_SDMS_SALES` blocker

`USER_OBJECTS` shows an `INVALID` package body and no package specification. `USER_SOURCE` was preserved before this task in `02_PKG_SDMS_SALES_existing_body_2026-12-11.sql`; `USER_ERRORS` reports `PLS-00201` and `PLS-00304`, consistent with the missing specification. Schema-visible dependency queries found no inbound/outbound dependencies; grants and synonyms were absent. The existing body remains untouched. Its archived code must be reviewed against the proposed spec before any eventual repair because a package spec mismatch can cause additional compilation errors.

The current backend does not call `PKG_SDMS_SALES`; it still writes sales directly and must be changed before the POS is enabled against the approved schema. Therefore a new package name can avoid breaking any existing package caller: after an approved name decision, the sales implementation could be installed as a new package (for example `PKG_SDMS_OPERATIONAL_SALES`) and the backend could call it. That would leave the invalid orphan untouched, but it is a naming change from the approved design and requires explicit approval plus updating package references and documentation. The prepared installer leaves the blocker untouched and installs schema, membership, discount, and reporting only. No `DROP` or replacement script is included. The existing name cannot be reused while preserving its current invalid body under the explicit no-drop/no-replace rule; a same-name repair requires a separate explicit authorization to remove that orphan body after backup verification.

## Backup gate

Backup status is **unverified**. The application schema account received `ORA-00942` querying `V$BACKUP_SET`, `V$RMAN_BACKUP_JOB_DETAILS`, and `V$DATABASE`. This proves only that backup status could not be inspected with this account; it does not prove that no backup exists. A DBA must verify a recoverable backup and report the database/PDB, backup time, and recovery-test/restore evidence. No DDL was executed.

## SQL folder review and prepared changes

All 43 SQL-folder files were inventoried by path and reviewed by role: documentation/install order (7), schema continuation (1), sequence verification (1), functions (5), procedures (1), sales package (2), trigger policy (1), cursor notes (1), discount (3), membership (2), business rules (1), staging and cleanup gates (5), reports (2), tests/validation (6), deployment/rollback (5). Existing install-independent functions and staging objects are already valid in Oracle; they are not re-run by the corrected master installer.

The original master installer preflight treated the orphan sales package body as a conflict and stopped before independent schema/package work. It also invoked `CREATE OR REPLACE` scripts for already compiled independent objects. `01_install_sdms_plsql.sql` is corrected to keep backup confirmation as a mandatory operator gate, check every referenced parent key column for an enabled/validated single-column primary/unique key, check new target conflicts, run the additive schema continuation, and install membership, discount, and reports in dependency order. It deliberately does not compile, replace, or drop `PKG_SDMS_SALES`. The continuation still fails closed on existing planned object names and is not resumable after a partial failure; use the existing recovery guide.

## Application compatibility findings

- The normalized design stores scope/effective dates/status on `SDMS_DISCOUNT_RULE_SETS`, while tier rows are in `SDMS_DISCOUNT_RULES`. Current Express discount queries still expect shop/date/status columns directly on `SDMS_DISCOUNT_RULES`; those queries must be aligned before enabling that UI.
- The prepared `SDMS_SALES` design requires client idempotency ID, request hash, and currency, and names catalogue IDs as `CATALOG_PRODUCT_ID`. Current Express sale handling still performs direct writes and does not implement the sole-writer `PKG_SDMS_SALES.PROCESS_SALE` contract. It must not be enabled against this migration as-is.
- Existing approved membership tiers (0–5: 0%, 6–11: 1%, 12–23: 2%, 24–35: 3%, 36+: 4%) are unchanged in the migration seed and package validation.
- Product catalog prices, new customers, memberships, and sales are not seeded. The approved migration's only initial records are shared configuration and the approved global membership discount set/tiers.

## Exact next actions

1. DBA: verify and document a recoverable Oracle backup. Until then, run no DDL.
2. User: choose whether the eventual sale writer keeps the approved name (which requires a separate explicit authorization to remove the preserved orphan body) or uses an approved new package name (which leaves the orphan untouched and requires backend reference updates).
3. After the backup gate and package-name decision, operator runs the corrected non-sales installer and reviews its complete spool output. Compile/test the sale writer only after its name and source are resolved.
4. Align the backend discount queries and route sale writes with the approved normalized schema and package contract; test each role before operational sales are enabled.

Current result: reconciliation and script preparation only; live database implementation was not executed.
