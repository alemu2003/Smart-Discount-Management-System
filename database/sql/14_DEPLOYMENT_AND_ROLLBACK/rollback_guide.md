# Deployment and recovery guide

## Before DDL

- Take and verify a normal Oracle database backup. Record the database/service, schema, date/time, operator, and migration file checksum.
- Run `03_verify_installation.sql` and preserve the output. Verify that all new target table/sequence/constraint/index names are absent, while the existing `SDMS_CUSTOMERS` objects match the approved definition.
- Do not seed product prices, shops, customers, memberships, or sales from historical records.

## During install

- Run the master script once with SQL Developer **F5**. Stop at the first error and retain the complete log.
- Oracle commits DDL implicitly. A script error does not roll back earlier tables, sequences, or indexes.
- Do not run staging cleanup or modify the source/staging/history tables.

## After partial failure

1. Do not rerun the master or continuation.
2. Do not drop, truncate, rename, or alter any object as a shortcut.
3. Use read-only dictionary queries to classify every target name as MATCH, MISSING, DRIFT, or CONFLICT.
4. Continue only with a reviewed script containing MISSING objects in dependency order. Stop on DRIFT/CONFLICT.
5. Compare the approved procedure in `docs/OPERATIONAL_MIGRATION_RECOVERY.md` and keep the spool log with the project.

## Rollback

This additive migration has no automatic rollback script. Do not issue DROP statements. Restore/recovery decisions are made using the verified normal backup and the saved object classification. Independent functions/packages are non-destructive to business rows; replacing them is done with reviewed `CREATE OR REPLACE` scripts.
