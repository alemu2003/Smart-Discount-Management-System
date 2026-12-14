# Verification results

Updated: 2026-12-12, Africa/Johannesburg.

Current application verification is summarized in [`docs/SDMS_FINAL_DATABASE_AND_SUBMISSION_VERIFICATION.md`](../../../docs/SDMS_FINAL_DATABASE_AND_SUBMISSION_VERIFICATION.md).

- Node test suite: 61 passed, 0 failed.
- Oracle authenticated role/API checks: 33 passed, including Central Admin, Shop Manager, Cashier, shop scope, Oracle chatbot responses, and denied cross-role routes. The test reports no database writes; password-based login was not tested.
- APP PL/SQL transaction tests: passed; test rows were not committed and table counts/stock were restored by rollback.
- APP sale/idempotency test: passed; related rows were verified and the transaction rolled back.
- Vite production build: passed; the existing large JavaScript chunk warning remains.
- Live Oracle inventory: 18/18 APP tables, 31/31 foreign keys enabled/validated, all 61 APP indexes valid, 17 APP sequences, and five enabled/valid triggers.

One unrelated legacy object remains invalid: orphaned `PKG_SDMS_SALES` body without a specification (PLS-00201 and PLS-00304). It is preserved, not repaired. Electron installer build/installation and clean-Windows testing were not performed in this verification.
