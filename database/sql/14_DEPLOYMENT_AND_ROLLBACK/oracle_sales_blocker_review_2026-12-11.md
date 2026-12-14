# Oracle sales package blocker review

Inspection date: 2026-12-11 (Africa/Johannesburg). Target: Oracle 21c XE, service `XEPDB1`, schema `SMARTDISCOUNT`.

## Live dictionary findings

- `USER_OBJECTS` contains one row for `PKG_SDMS_SALES`: an `INVALID` `PACKAGE BODY`, created and last changed at 2026-12-11 10:23:55 local time. There is no `PACKAGE` specification row. The specification is genuinely absent in this schema.
- `USER_SOURCE` contains 212 lines for the package body. The source, preserved from the live dictionary, is in [02_PKG_SDMS_SALES_existing_body_2026-12-11.sql](02_PKG_SDMS_SALES_existing_body_2026-12-11.sql). The archive is not an installer input and must not be run.
- `USER_ERRORS` reports PLS-00201 and PLS-00304 at the package body declaration: it cannot compile without a specification.
- `USER_DEPENDENCIES`, the reverse dependency lookup in `ALL_DEPENDENCIES`, and the accessible `ALL_SYNONYMS` lookup returned no rows for this object. `USER_TAB_PRIVS_MADE` returned no grants on it. No schema-visible static dependents, synonyms, or object grants were found. This cannot rule out external client code that references the name dynamically or from another database.
- The body source references the proposed operational tables and the membership/discount packages. Those references are unresolved until the continuation schema and packages exist. Its source also includes `CANCEL_SALE`; the preserved source is not approved implementation and is not suitable for installation.

## Backup verification

Backup status is **unverified**. Queries to `V$BACKUP_SET` and `V$RMAN_BACKUP_JOB_DETAILS` returned ORA-00942 because this account lacks access to those views. This does not prove that no backup exists. No RMAN catalog, backup destination, or restore validation was accessible from this session. The installer must only be run after a DBA/operator verifies a current recoverable backup out of band.

## Safe options and impact

The current body is orphaned from Oracle's package-spec dependency model: there is no specification, no schema-visible dependent object, no synonym, and no grant found. After the source archive exists, `DROP PACKAGE BODY PKG_SDMS_SALES` would remove that invalid body only; it would not drop tables or data. It is still a DDL change, cannot be undone by Oracle rollback, and may affect external callers or investigation of how the body was created. No drop or replacement was performed. Approval is required before taking that action.

An alternate package name such as `PKG_SDMS_SALES_V2` would avoid replacing the orphaned object and would not break the current repository application: its Express sale route currently performs direct SQL and does not invoke `PKG_SDMS_SALES`. However, the approved SQL package tests and integration design expect `PKG_SDMS_SALES`; using a new name requires updating those interfaces and later changing the application integration to call the new name. It also cannot bypass the separate verified-backup gate. This alternative was evaluated but not applied.

## Installer review

The initial `01_install_sdms_plsql.sql` checked all dependent package/function names as one conflict set, so the existing sales body blocked even unrelated schema/package work. On 2026-12-11 the installer was corrected to leave `PKG_SDMS_SALES` out of the preflight/install sequence, reuse the already compiled independent foundation, and install the additive schema followed by membership, discount, and reports. The sales body remains an explicit blocker only for using that exact sales package name; it is not dropped or replaced. See [phase 1 reconciliation](phase1_reconciliation_2026-12-11.md) for the non-destructive alternate-name option and exact backup gate.

## Required operator action

To proceed with the current package name, first verify a recoverable database backup with the DBA, then explicitly approve dropping **only** the archived invalid `PKG_SDMS_SALES` package body. After those two conditions are met, the package-name preflight can pass and the approved operational installation can be run. Until then, neither the master installer nor operational DDL/packages should be run.
