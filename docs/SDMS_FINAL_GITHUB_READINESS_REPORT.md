# SDMS Final Data Cleanup and GitHub Readiness Report

Date: 12 December 2026

## Contact display and verification

Removed `(sample; unverified)` and `(unverified)` suffixes from displayed customer email and phone values in the customer table and POS search/selected-customer views. Contact values remain clean in the database fields. A missing phone displays as `Phone pending verification`. The customer editor separately explains that sample contacts have not been independently verified and that valid formatting does not establish ownership.

The APP customer schema has no email/phone verification-status columns. This change did not add a verified flag or change any customer email or phone value. Read-only audit results for `SMARTDISCOUNT/XEPDB1`:

- 240 customer rows reviewed; zero malformed emails, zero test-domain emails, zero duplicate email groups.
- 120 `gmail.com` and 120 `yahoo.com` addresses, all lower-case and syntactically valid.
- 97 phones pass country-aware validation; zero invalid or country-mismatched non-null values.
- 143 phone fields remain empty and pending confirmation.
- The case-insensitive unique email index is present and valid.

Contact details are not represented as independently verified merely because the inline suffix was removed. No contact information was invented or modified in this task.

## APP product catalogue

The read-only preflight inspected all 240 `APP_PRODUCTS` rows. Each is marked `DEMO_SEED='Y'`; all product names still match their existing commodity and unit-of-measure fields. There are 240 distinct product IDs, SKUs and barcodes. The schema has no manufacturer-verification marker, and no supplier rows exist, so the existing demo brand values could not be verified as actual manufacturers. They were replaced with consistent fictional display brands by product department:

| Department | Fictional display brand |
|---|---|
| Baby care | LittleSteps |
| Bakery | Golden Crust |
| Beverages | ClearSpring |
| Canned foods | Pantry Choice |
| Cleaning supplies | HomeBright |
| Cooking ingredients, staple foods | Daily Harvest |
| Dairy | DairyFresh |
| Fish and seafood | Ocean Harvest |
| Frozen foods | FreezerFresh |
| Fruits and vegetables | Fresh Valley |
| Household goods | HomeBright |
| Meat and poultry | FarmChoice |
| Personal care | PureCare |
| Snacks | SnackHouse |
| Stationery | OfficeBright |

Toiletries, health essentials, pet supplies and breakfast foods are supported in the shared category mapping for future seed data. No products in those departments were present in the current 240-row catalogue.

The DML updated only `APP_PRODUCTS.BRAND` for the 240 demo-seeded products. `APP_TRG_PRODUCTS_UPDATED_AT` is enabled and automatically set `UPDATED_AT` during each update. Product names/specifications, IDs, category and shop relationships, SKUs, barcodes, prices, cost, stock/reorder levels, status, and creation timestamps were verified unchanged. Product catalogue tables, POS search/results and product reports now show the English sample brands. Historical sales line snapshots remain untouched. Sales, payments, discounts, sale details, memberships, audit rows, stock movements, categories, shops, users and suppliers had matching before/after counts:

| Oracle table | Rows after update |
|---|---:|
| APP_PRODUCTS | 240 |
| APP_SALE_DETAILS | 794 |
| APP_SALES | 328 |
| APP_PAYMENTS | 328 |
| APP_DISCOUNT_APPLICATIONS | 258 |
| APP_MEMBERSHIPS | 240 |
| APP_STOCK_MOVEMENTS | 6 |
| APP_AUDIT_LOG | 333 |
| APP_SUPPLIERS | 0 |
| APP_CATEGORIES | 20 |

No supplier/manufacturer relationship or stock movement was created. A private, gitignored brand rollback snapshot was written to `data/sdms-brand-standardization-backup-20261212145750-191ab6f1.json`. This is a local data-change snapshot, not an Oracle backup. To restore only the prior brand values, after reviewing the current database state:

```powershell
node scripts/standardize_app_product_brands.cjs --rollback data/sdms-brand-standardization-backup-20261212145750-191ab6f1.json
```

The rollback refuses if any product's brand has changed from this migration's output. It updates `UPDATED_AT` through the same database trigger.

All 12 specifically requested English product labels were checked in the database audit. The remainder of the catalogue was checked against existing commodity and unit fields. The original Dunnhumby data and historical product labels were not changed.

## Application and folder structure

The project has one root package manifest and separate source directories:

```text
SDMS_Desktop_App/
├── frontend/              React/Vite UI and assets
├── backend/src/           Express API, Oracle integration and authorization
├── database/sql/          SQL/PLSQL objects and migration history
├── desktop/electron/      Electron shell and packaging assets
├── tests/                 Automated tests
├── docs/                  Technical and delivery documents
├── scripts/               Audits, maintenance and test runners
├── data/                  Approved source data and local-only backups
├── release/               Local packaging output
├── package.json
└── package-lock.json
```

The updated category-to-brand map is shared by the Oracle maintenance script and future generated demo states. The existing approved mock JSON was not edited; its SHA-256 remains `631dc95e93cec98241f0be10b7eee1f61e12bd2e3be1c387b4b6ed6a578bf4e5`. The root `.gitignore` excludes `.env`, `node_modules`, build/release output, Electron build caches, the approved private customer rollback snapshot, and the product-brand rollback snapshot.

## GitHub security/readiness review

- `.gitignore` excludes `.env` and `.env.*`, while allowing `.env.example`; it also excludes dependency folders, Vite output, release output/caches, and local rollback backups.
- A high-confidence scan found no Oracle password/connection credential or private-key pattern in the application source, database scripts, tests or documentation. The only match was a placeholder in `.env.example`; no placeholder value is repeated in this report.
- No private-key files were found in source/data folders.
- `npm.cmd ls --depth=0` passed; installed top-level dependencies match the package manifest and lockfile.
- No `.git` directory or repository metadata exists. Git tracked/staged state and prior history therefore cannot be checked. `.env` is ignored by the current rules, but it cannot be described as untracked until a repository exists.
- No repository was initialized, no commit or push was made, and no release was published. Existing ignored build/cache/release directories were left in place; source files were not deleted.

## Tests actually run

- `node --test tests/*.test.cjs` — 59 passed, 0 failed. Includes bilingual customer generation, sample email uniqueness, category brand consistency, clean contact displays, and brand search/display checks.
- `npm.cmd run build` — passed. Vite reports the main JS chunk exceeds its 500 kB advisory threshold; the build completes.
- `node scripts/audit_app_customers.cjs` — read-only Oracle audit passed: 240 customers, valid unique email addresses, 97 valid phone values and 143 pending.
- `node scripts/audit_app_product_brands.cjs` — read-only Oracle audit passed: all 240 demo rows have approved English brand labels, identifiers remain unique, and the expected 12 English product labels are present.
- `node scripts/standardize_app_product_brands.cjs --preflight` — passed after the update; verifies 240 expected rows, all demo-seeded, and product names matching commodity/unit.
- `node scripts/test_app_auth_roles_http.cjs` — passed Oracle `/api/health` (`connected`) and 29 role/dashboard/shop/chatbot/sale-quote/product-brand-search/report checks. No database writes. Password login was not tested.
- `node scripts/test_app_oracle_api_rollback.cjs` — passed customer/product/stock/membership/category/discount/report checks in a transaction that rolled back; APP counts remained unchanged.
- `npm.cmd ls --depth=0` — passed.
- `npm.cmd run desktop:dev` — backend and Vite started successfully. Electron did not start because Windows denied the AppContainer sandbox access to `node_modules/electron/dist`; `concurrently` stopped the other processes. No Windows ACL/security changes were made.

The tests exercise Oracle role authorization and data operations through the API; they do not perform password logins. The Electron window, installer, and clean-computer behavior were not verified. The installer was not built or distributed.

## Run commands

From the project root, with the authorized development `.env` configured:

```powershell
npm install
npm run frontend:dev
npm run backend:dev
npm run desktop:dev
npm run build
node --test tests/*.test.cjs
```

`npm run test:responsive` is currently blocked by the same Windows Electron AppContainer ACL condition. Oracle credentials belong only in the backend environment, never in frontend variables or installer files.

## Remaining work before a GitHub push

1. Initialize a repository only after explicit authorization; review `git status --ignored` and confirm `.env` and both rollback snapshots stay ignored before staging.
2. Resolve the Electron sandbox issue on an authorized Windows environment, then run actual desktop/UI and installer tests.
3. Perform an authorized password-login test for each role when test credentials are provided through a safe route.
4. Do not claim the demo contacts are real or mailbox-verified. Collect real customer contact details only through the approved verification process.
5. Request separate approval before committing, pushing, publishing a release, or distributing an installer.
