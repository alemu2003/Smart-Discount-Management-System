# SDMS Final System Test Report

**Date:** 2026-12-12  
**Scope:** current workspace implementation; Oracle target `SMARTDISCOUNT/XEPDB1` where stated.  
**Production data:** no migration was rerun and no test DML was committed. Trigger DDL was additive and explicitly requested. Every live DML integration check was rolled back.

## Tests executed

| Test | Result | Evidence / limits |
|---|---|---|
| `node --test tests/*.test.cjs` | Passed | 53 passed, 0 failed. Covers roles, mode config, mock persistence, POS calculations, chatbot SQL validation/retrieval, question-bank count, Ollama-unavailable behavior, quote scope/errors and shop management. |
| `npm.cmd run build` | Passed | Vite production build completed. Existing large JavaScript chunk warning remains. |
| `node scripts/test_app_auth_roles_http.cjs` | Passed | Oracle-backed JWT role reload and API read-only checks. Admin/Manager/Cashier dashboards, role denials, chatbot fixed Oracle intents, membership policy lookup, manager quote, and active-member quote passed. `databaseWrites:false`; `passwordLoginTested:false`. |
| `node scripts/test_app_sales_rollback.cjs` (Cashier 42) | Passed | Sale retry returned one sale and related rows; stock restored; transaction rolled back. |
| `SDMS_TEST_ACTOR_ID=41 node scripts/test_app_sales_rollback.cjs` (Shop Manager) | Passed | Same package sale/idempotency checks as the Cashier, scoped to manager's assigned shop; rollback confirmed. |
| `node scripts/test_app_plsql.cjs` | Passed | APP functions, full shop policy override/global resolver, management and operation routines, role scope, and rollback counts/stock passed. |
| `node scripts/test_app_oracle_api_rollback.cjs` | Passed | All three role checks, Oracle reports, CRUD and stock movement operations passed; row counts unchanged after rollback. |
| `node scripts/deploy_app_triggers.cjs --apply` | Passed | Five triggers `VALID`; positive and rejection behavior tests passed in a transaction; table counts were identical before/after rollback. |
| Ollama executable/service probe | Not available | No `ollama` executable, no service at `127.0.0.1:11434`, and zero installed models were found on this development computer. Unit checks cover explicit unavailability and preservation of fixed intent/help paths. |

The final automated suite ran after implementation and documentation updates. The separate trigger read-only preflight is recorded in the trigger report.

## Role coverage

- **Central Admin:** live Oracle dashboard, admin shop list/detail, system-wide chatbot intents and role denials were verified. Login credentials/password flow and each CRUD page through the rendered desktop UI were not exercised.
- **Shop Manager:** dashboard and restricted access verified. Live sale quote with current product and active membership verified. Sale package transaction and retry verified under rollback.
- **Cashier:** dashboard, cashier-scoped chatbot and role denial verified. Sale package transaction/retry was verified under rollback. A live rendered POS checkout was not performed.

## Database safety

- Live Oracle tests were directed to `SMARTDISCOUNT/XEPDB1` and used existing active test identities/products. Sale, detail, payment, audit, movement, API CRUD, and trigger behavior DML was rolled back. No test DML was committed; Oracle sequence gaps are expected.
- Trigger DDL added five named APP triggers. No data table, existing `SDMS_*` object, auth record, role, shop or APP package was dropped or replaced.
- No mock-data migration or persistent sale was run for this task.
- The prior invalid legacy `PKG_SDMS_SALES` object was not touched.

## Not performed / release limitations

- No Electron GUI installation/shortcut launch test, actual login form test, receipt printer test, or clean Windows VM test was performed.
- No installer was generated or distributed. Existing winCodeSign symlink permissions remain unresolved; no Windows security settings were changed.
- No externally hosted HTTPS API, DNS, VPN, firewall, TLS certificate, or remote tester connectivity was deployed or tested. The local API/Oracle checks do not prove remote access.
- General Ollama questions cannot be demonstrated on this workstation. In production, fixed reviewed intents and verified help do not require Ollama; open-ended model classification does. Configure a private Ollama service on/near the API server or an authorized central service and set server-side `OLLAMA_BASE_URL`/`OLLAMA_MODEL`; do not bundle Ollama/model files or expose the service publicly.
- Manual exceptional discounts are not implemented because the schema cannot record required reason, approver, limit and sale linkage.
- The live `APP_PKG_SALES` policy resolver still differs from `APP_PKG_RULES` for an incomplete active shop override. The quote API blocks the mismatch. Resolve and rollback-test the package update before relying on incomplete shop-set global fallback.
- Historical profitability is not reported; cost completeness and time alignment have not been verified.

## Overall status

The code build, automated checks, live API authorization checks and rollback-only Oracle business/trigger checks pass. The application is not yet externally deployable or fully release-ready because central HTTPS infrastructure, live Ollama/general-query service, desktop install verification, and the APP sale-package policy mismatch remain open.
