# SDMS final production readiness — 2026-12-12

This report records the final implementation and verification state for the Oracle-only operational application. It supersedes the earlier implementation status dated 2026-12-11, which predates creation and population of the APP schema.

## Operational data and API

- The packaged and live application is configured for `SDMS_DATA_MODE=ORACLE`. The backend no longer starts or falls back to the mock store. Legacy operational `/admin/*` and `/shop/*` routes cannot fall through to the old SDMS handlers. Historical Dunnhumby endpoints remain separate and read-only.
- Operational sales, payments, dashboards, reports, catalog, customers, memberships, discounts, stock, audit, notifications and settings are served from APP tables. Authentication still uses existing Oracle users and roles. Shop reads use `SDMS_SHOPS`; shop editing is disabled in this UI/API.
- Chatbot database answers use Oracle queries constrained by the authenticated role, shop and cashier. Database writes are not exposed through chatbot intents.
- APP schema and the mock import were already created/completed before this finalization. This work did not rerun the migration or alter SDMS tables, authentication rows, shops, or credentials.

## Live Oracle verification

The scripts below connected to `SMARTDISCOUNT` on `XEPDB1` and returned successfully on 2026-12-12:

- `node scripts/test_app_auth_roles_http.cjs`: Oracle mode and Oracle permission reload verified; Admin, Manager and Cashier route checks passed; unauthorized role access returned 403; legacy operational endpoint returned 404; chatbot answers for each role came from Oracle and respected scope. This test made no database writes. Password-login was not exercised.
- `node scripts/test_app_oracle_api_rollback.cjs`: dashboard/shop access, role restrictions, all eight report types and CRUD for categories, customers, products/stock, memberships and shop discount policy passed. Product/report results were shop-scoped. The test transaction rolled back and all APP counts were unchanged. Sales and payment reports reconciled at 3,439,620.92 across 314 completed sales/payments.
- `node scripts/verify_app_migration.cjs`: approved source SHA-256 matched `631dc95e93cec98241f0be10b7eee1f61e12bd2e3be1c387b4b6ed6a578bf4e5`; run 1 is `COMPLETED`; 2,758 ID mappings are unique; all 31 foreign keys are enabled and validated; all 323 imported sales and their details, payments, discounts and audit links verified without orphans; duplicate sale source IDs 201–203 map by client transaction; all three approved duplicate receipt pairs remain present. Verification is read-only.

At verification time the live table counts were: categories 20, customers 240, products 240, suppliers 0, memberships 240, discount rule sets 1, rules 5, exclusions 0, sales 326, sale details 791, discount applications 256, payments 326, stock movements 3, audit log 327, notifications 0, system settings 1, migration runs 1, ID maps 2,758. The migration manifest's imported counts remain sales 323, details 788, discounts 253, payments 323 and audit events 324. The 3 additional sales and related rows are live operational data, not migration records. The 3 stock movements are live application activity; no historical movements were imported.

## Local checks and packaging

- `node --test tests/*.test.cjs`: 33 passed, 0 failed.
- `npm run build` passed. Vite reported one frontend chunk over 500 kB (733.87 kB minified); this is a performance warning, not a build failure.
- Electron Builder completed the final NSIS packaging run. Installer: `release/SDMS  Smart Discount Management System Setup 1.0.0.exe`, 129,701,774 bytes, SHA-256 `EF3C15D455FCE638A99A89E3C7E9E443460A5C1BA172D9CD13AD54D4BB4E4E64`. The installer is unsigned; executable signing was skipped because no signing identity is configured.
- The final `app.asar` was inspected: it contains `.env.example`, Electron main/preload files and `backend/src/index.cjs`. It excludes `backend/src/mockApi.cjs`, `backend/src/mockStore.cjs`, mock maintenance utilities, and `data/sdms-demo-data.json`. An operator must configure `%APPDATA%\\SDMS\\.env` with the Oracle connection and JWT secret before first launch. Packaged startup using the operator's profile configuration was not exercised.
- `npm run test:responsive` could not start Electron: Windows denied the AppContainer sandbox access to `node_modules/electron/dist` because its ACL lacks the `ALL APPLICATION PACKAGES` read/execute entry. No ACL changes were made, so responsive behavior was not verified in Electron this run.
- There is no Git repository metadata in this workspace, so no commit or remote push was possible.

## Remaining verification limits

- Password login was not tested to avoid changing existing authentication data or relying on an undisclosed test password. JWT role authorization was exercised.
- No install/upgrade was run on an operator workstation, no production credentials were copied into the build, and no live cashier checkout was committed as part of finalization. Rollback-safe CRUD tests verified transactional writes without changing final database counts.
- Historical reports remain separate from operational RWF reporting. No Dunnhumby amount is presented as an SDMS sale.

The current database programming layer, its Oracle object inventory, package tests, and remaining approval gate are documented in [the final PL/SQL implementation report](SDMS_FINAL_PLSQL_IMPLEMENTATION_REPORT.md).
