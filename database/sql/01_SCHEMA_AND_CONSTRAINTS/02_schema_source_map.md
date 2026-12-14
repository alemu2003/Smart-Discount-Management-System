# Current schema source map

The current application schema contains exactly the approved 18 APP tables. The complete CREATE TABLE, keys, constraints, indexes, and sequence DDL is retained in `../15_APP_MOCK_MIGRATION/01_app_schema.sql`; the APP-only operational objects and PL/SQL are in `../16_APP_OPERATIONAL` and `../17_APP_PLSQL`.

The earlier `SDMS_*` operational continuation and frontend-field scripts have been moved to `../99_ARCHIVE/legacy_sdms` for historical comparison and must not be run. The existing `SDMS_SHOPS`, `SDMS_USERS`, and `SDMS_ROLES` remain external authoritative dependencies; no duplicate versions are created here. Run the read-only files in this folder to inspect columns, constraints, and indexes.
