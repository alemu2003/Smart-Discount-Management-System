# SDMS SQL execution order and current live state

## Current database

The `SMARTDISCOUNT` schema on `XEPDB1` is already provisioned with the 18 APP tables, APP constraints, sequences, indexes, PL/SQL objects, views, and five enabled APP triggers. Operational data is present. The mock migration has already run and must not be rerun. This repository's install scripts are not a production repair command.

For read-only review, connect to the intended schema and run the metadata checks in this order:

1. `../01_SCHEMA_AND_CONSTRAINTS/02_verify_app_constraints.sql`
2. `../02_SEQUENCES_AND_IDENTITIES/02_verify_app_sequence_coverage.sql`
3. `../06_TRIGGERS/06_verify_trigger_inventory.sql`
4. `../05_PACKAGES/03_verify_package_compilation.sql`
5. `../04_PROCEDURES/01_verify_procedure_status.sql`
6. `../12_REPORTING_AND_ANALYTICS/03_verify_reporting_objects.sql`

Use SQL Developer **Run Script (F5)**. These are read-only queries. Current application customer data is in `APP_CUSTOMERS`; shops and authentication continue to use the existing authoritative tables.

## New isolated installation only

For a separate, isolated schema, review the migration/installation source and the backup and recovery requirements in `../14_DEPLOYMENT_AND_ROLLBACK` before any DDL. Oracle DDL commits independently. Stop after any error and classify the partial object state; do not rerun an install or migration script blindly. Do not run `99_ARCHIVE` content.

The legacy `PKG_SDMS_SALES` body has a recorded compile error because its specification is absent. It is historical and not to be recreated or dropped in this verification task. Current APP business logic uses the APP packages and API implementation.
