# SDMS completion status — 2026-12-11

Project: SDMS Desktop App. Oracle target: 21c XE / `XEPDB1` / `SMARTDISCOUNT`.

## Work completed in this pass

- Central Admin dashboard now checks for operational tables and returns real Oracle summaries, status counts, customer registrations, membership growth, completed sales, discounts, average sale value, product/shop performance, recent receipts, registrations, and audit events when their source tables exist. Missing operational tables remain explicitly unavailable. Historical Dunnhumby values stay in separate cards and charts labeled as source units without a currency.
- Shop and cashier dashboards continue using server-side assigned-shop filters; cashier sales use the authenticated cashier ID. Shop dashboard now includes shop details and active/expired/inactive membership counts when installed.
- Added `/api/analytics` with date, interval, and Central Admin shop filters. Its queries are role-scoped and use operational Oracle tables only. It reports daily, weekly, or monthly sales, membership registrations, membership discount tiers, product performance, customer registrations where scope permits, catalogue totals, and Central Admin shop comparisons. Empty data and missing tables have separate messages. Imported historical analytics remain separate.
- Report PDFs now fetch all report pages before offering export, with a clear 50,000-row limit. Membership status filtering is applied in Oracle and report output includes the current active/expired/inactive state plus report filters. The existing branded PDF layout retains repeated table headings and page numbers.
- The chatbot now answers known application guidance without requiring Ollama and has deterministic, allowlisted Oracle intents for active shops, registered customer count, current active memberships, this-month discounts, this-week sales, best-selling products, and top shops. Non-admin shop and cashier SQL binds come from the authenticated token. Chatbot schema prompts and query validation now exclude customer names, IDs, phone numbers, email, date of birth, addresses, and credential fields.
- The existing SQL folder and dated `PKG_SDMS_SALES` source archive remain intact. The invalid package body was not dropped or replaced.

## Verification

- Frontend production build: passed. Vite reports a large JavaScript chunk warning; build completed.
- Electron `main.cjs`, `launch.cjs`, and `preload.cjs` syntax checks passed. Packaging was not run.
- `npm.cmd run test:roles`: 9/9 passed.
- `npm.cmd run test:chatbot`: 10/10 passed, including cross-shop/cashier binding and PII filtering.
- `node --check backend/src/index.cjs` and `node --check backend/src/chatbot.cjs`: passed.
- Express health endpoint on an isolated test port returned HTTP 200 and Oracle `XEPDB1` connected. Unauthenticated analytics and chatbot requests returned HTTP 401.
- Read-only Oracle chatbot intent checks returned 4 active shops and 5,943 customer records. Membership and sales intents correctly reported unavailable because their tables are absent.
- Current dictionary inventory remains 25 tables, 30 indexes, 5 sequences, 4 functions, 1 procedure, 1 package specification, and 2 package bodies. `SDMS_CUSTOMERS` exists; memberships, catalogue, rules, exclusions, sales, sale details, audit, and system settings are absent. The only `PKG_SDMS_SALES` object remains an invalid package body without its specification, with PLS-00201 and PLS-00304.
- Ollama is configured for `qwen2.5:3b`, but the local service refused the connection. Deterministic help and common database intents work without it; other free-form questions still require Ollama.

## Not verified or blocked

- Operational schema/packages were not installed. Backup status remains unverified because this account cannot query the RMAN backup views. The invalid orphan package body is preserved; no operational schema DDL or package replacement was attempted.
- Membership and sales records cannot yet be created, so real operational report PDFs and membership/discount report downloads could not be generated or tested. The API deliberately returns schema-not-ready errors instead of fabricated records.
- Dashboard, analytics, and report queries against the new operational tables are implemented but cannot be exercised until the approved schema is deployed and populated through real user operations.
- Full authenticated UI testing as each Oracle role and Electron packaging were not performed in this pass. The production web build succeeded; the prior role-policy tests pass.
- Notifications remain unavailable: no notification table is present in the approved schema.

## Action required to finish database integration

Have a DBA verify a recoverable backup, then explicitly approve dropping only the archived orphan `PKG_SDMS_SALES` package body if retaining the existing package name. Until these conditions are met, do not run the master installer. After safe deployment, compile and test membership, discount, sales, and reporting packages; then replace direct Express sale writes with the approved package integration and verify real reports under all three roles.
