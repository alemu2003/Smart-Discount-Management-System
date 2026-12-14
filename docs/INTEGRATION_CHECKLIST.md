# SDMS Oracle integration and migration checklist

This checklist distinguishes current verified behavior from work not yet implemented. The full operational migration is still pending. The approved customer-only DDL has been executed in Oracle: `SDMS_CUSTOMERS`, its sequence, constraints, and indexes exist. The table contains 5,942 user-approved generated demo profiles based on anonymized public customer IDs; generated names and placeholder contacts are clearly identified in the UI. No other operational table/package/trigger migration has been run.

## Existing verified behavior

- [x] Authentication, bcrypt password hashing, JWT handling, and role/shop lookup remain in the Node.js backend.
- [x] Imported Dunnhumby history remains separate from operational sales; no historical store-to-shop mapping is inferred.
- [x] The POS does not create a local receipt; `POST /api/shop/sales` is an Oracle API endpoint, though it currently writes directly in Express.
- [x] Missing-table API responses are errors or explicit unavailable states rather than fabricated business totals.
- [x] `SDMS_CUSTOMERS` now exists and was verified after creation and demo-profile import; the remaining nine proposed operational tables are absent from the live schema.
- [ ] Recheck the current Oracle object inventory immediately before any remaining migration run; the historic inventory snapshot predates customer-table creation and profile import.

## Migration approval and recovery

- [ ] Review and explicitly approve `docs/central_admin_operational_schema.sql` before execution.
- [ ] Review `docs/PLSQL_OPERATIONAL_DESIGN.md`, including the global serialization lock, override precedence, Thin bind contracts, and explicit global-tier seed.
- [ ] Review `docs/OPERATIONAL_MIGRATION_RECOVERY.md`; establish a verified backup, spool log, named-object preflight, and operator to record checkpoints.
- [ ] Immediately before execution, run the read-only inventory in the recovery document. Stop on any name conflict or metadata drift; do not drop/rename/modify existing objects.
- [ ] Execute the reviewed DDL in approved phases only. On failure, stop and classify every object MATCH/MISSING/DRIFT/CONFLICT before preparing a continuation. Never rerun the original script blindly.
- [ ] Verify all ten tables, named constraints/indexes, eight named sequences, currency and lock settings, and exactly one active unbounded global membership set with the five approved tiers.

## PL/SQL implementation still required

- [ ] Implement and compile `FN_COMPLETED_MONTHS`, `FN_MEMBERSHIP_DISCOUNT`, `FN_CALCULATE_DISCOUNT`, and `FN_CALCULATE_FINAL_TOTAL` against the approved DDL.
- [ ] Implement `PKG_SDMS_USERS`, `PKG_SDMS_MEMBERSHIP`, `PKG_SDMS_DISCOUNT`, `PKG_SDMS_SALES`, and `PKG_SDMS_REPORTS` with the documented built-in scalar/CLOB/REF CURSOR interfaces.
- [ ] Ensure `PKG_SDMS_SALES.PROCESS_SALE` uses a savepoint and never commits; Express remains the only commit/rollback owner.
- [ ] Ensure every discount publication first locks `DISCOUNT_GLOBAL_LOCK`, then any shop rows in ascending ID order; same-scope active intervals cannot overlap. Shop overrides are complete and take precedence over global defaults during their periods.
- [ ] Ensure an active member sale fails clearly if neither a valid shop override nor global membership set is available; do not read legacy discount rows or silently grant zero.
- [ ] Implement audit triggers/package writes only for operational tables and safe account metadata on `SDMS_USERS`; never audit credentials, password hashes, tokens, secrets, or imported/staging tables.

## Express and frontend integration still required

- [ ] Refactor `POST /api/shop/sales` to call only `PKG_SDMS_SALES.PROCESS_SALE`; pass a client transaction UUID and canonical SHA-256 request hash; remove direct sale inserts, discount calculation, and stock writes from Express.
- [ ] Add retry behavior: same shop/key/hash returns the existing receipt; same key with a different hash returns conflict. Express reads result details on the same connection and commits only after all work succeeds.
- [ ] Update customer/membership write routes and `/api/users` writes to package/audit-safe operations while keeping bcrypt and JWT in Node.
- [ ] Update `/api/admin/shops` operations for FK safety and publication-lock behavior.
- [ ] Update `/api/admin/catalog-products` and `GET /api/shop/resources/catalog-products` payloads/forms for mandatory positive price and explicit inventory tracking/stock state. Keep `/api/admin/products`, categories, and historical routes read-only over imported tables.
- [ ] Update `/api/admin/discount-rules` reads and disable its legacy writes; route complete-set create/replace/deactivate and per-rule exclusions through `PKG_SDMS_DISCOUNT`. Update the Discount Rules UI and API helpers to submit catalogue product IDs and render rule-set scope/version.
- [ ] Update `/api/admin/dashboard` and `/api/dashboard`, admin/shop sale reads, and `GET /api/reports` for the finalized schema, sale currency, and rule provenance.
- [ ] Add a Central Admin authorized system-settings API only for shared keys such as operational currency. Keep device preferences local unless product requirements make them account-wide. There is no current `/api/settings` route.
- [ ] Update error mapping and UI states for missing/inactive rules, insufficient stock, duplicate transaction retry, and currency display.

## Database grants and verification still required

- [ ] Replace/restrict schema-owner runtime access. Grant the application runtime required SELECT and package EXECUTE privileges, but no direct DML on rule/sale tables that would bypass the package workflows.
- [ ] Load reviewed operational catalogue entries with real shop prices and explicit inventory mode/quantity. Do not make imported `SDMS_PRODUCTS` rows directly sellable.
- [ ] Test the actual `oracledb` Thin binds against compiled packages: CLOB JSON input as STRING, scalar OUT binds, SYS_REFCURSOR fetch/close, nullable inputs, and transaction rollback.
- [ ] Run API role/scope tests for Central Admin, Shop Manager, and Cashier after accounts are provisioned.
- [ ] Run concurrency and correctness tests: global/shop publication collision, same-scope overlap rejection, override precedence, duplicate key race, conflicting hash, stock oversell, shop/cashier mismatch, exclusion application, tier coverage, currency persistence, receipt/line reconciliation, and audit rollback.
- [ ] Confirm no historical/staging row counts or values changed and no historical source currency was relabeled.
- [ ] Configure database backup/restore and retention for audit data.

## Route inventory reference

The full exact existing route list and required per-route changes are in `docs/ORACLE_INTEGRATION_AUDIT.md` under “Exact existing route inventory affected by the operational schema.” There is no current `/api/admin/reports` handler and no `/api/settings` handler; reports use `GET /api/reports`, while account settings use the auth profile/password routes.
