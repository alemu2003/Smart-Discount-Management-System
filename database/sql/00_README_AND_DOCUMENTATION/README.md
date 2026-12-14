# SDMS SQL documentation index

The current application database is the 18-table `APP_*` operational schema in Oracle schema `SMARTDISCOUNT`, service `XEPDB1`. The live database was provisioned and migrated previously; installation and migration files in this repository are not to be replayed against production.

Start with [`database/sql/README.md`](../README.md) for the folder map and execution order, then use [`execution_order.md`](execution_order.md) for current read-only checks. The authoritative APP schema DDL is `../15_APP_MOCK_MIGRATION/01_app_schema.sql`; APP packages, functions, and views are in `../17_APP_PLSQL`.

## Object boundaries

- Operational customers: `APP_CUSTOMERS`.
- Operational sales and related records: `APP_SALES` and related APP tables.
- Shops and authentication: existing `SDMS_SHOPS`, `SDMS_USERS`, and `SDMS_ROLES`.
- Historical SDMS operational schemas and superseded scripts: `../99_ARCHIVE/legacy_sdms`; comparison only, not current deployment source.

No mock migration, schema installation, trigger installation, staging cleanup, or destructive SQL is authorized by this documentation. Use read-only metadata checks in `01_SCHEMA_AND_CONSTRAINTS`, `02_SEQUENCES_AND_IDENTITIES`, `06_TRIGGERS`, and `17_APP_PLSQL`.
