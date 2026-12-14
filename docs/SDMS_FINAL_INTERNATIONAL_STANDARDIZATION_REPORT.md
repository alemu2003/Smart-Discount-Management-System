# SDMS Final International Standardization and Project Completion Report

Date: 12 December 2026

## Completed data review and changes

All 240 operational customer rows and 240 operational product rows were reviewed directly in Oracle `SMARTDISCOUNT` on `XEPDB1`. All rows in both sets carry `DEMO_SEED='Y'`; the transformation was limited to those demo-seeded APP master records. No `SDMS_*` data, authentication data, real customer records, or Dunnhumby records were changed.

| Area | Reviewed | Changed | Current result |
|---|---:|---:|---|
| APP customers | 240 | 240 display names and emails | 120 English and 120 French fictional full names; unique lowercase generated Gmail/Yahoo-shaped addresses |
| Customer phones | 240 | 143 cleared | 97 approved seed examples retained in E.164 format, sample/unverified; 143 blank and pending confirmation |
| APP products | 240 | 240 product display names | English labels derived from existing commodity and unit; 40 distinct labels, six product records per label |
| APP categories | 20 | 0 | Existing names/descriptions already English |
| Authentication display names | 3 active accounts reviewed | 0 | No demo-seed marker; names, usernames, password hashes, IDs, roles and assignments preserved |
| Shop directory | 5 records reviewed | 0 | Existing shops, identifiers and status preserved |
| Suppliers/other sample named entities | 0 supplier records | 0 | No source supplier records to standardize |

The demo-state generator now uses the same 120/120 English/French unique customer-name and Gmail/Yahoo sample-email generator, and product labels derived from commodity/unit fields. New demo customer records use the same sample email domains. The approved source JSON file was not edited; its SHA-256 remains `631dc95e93cec98241f0be10b7eee1f61e12bd2e3be1c387b4b6ed6a578bf4e5`. That preserved input and any already-persisted local mock store are not rewritten by the generator change; explicitly selecting a legacy mock dataset can therefore still show its old values. The normal application path remains Oracle. Legacy migration/audit scripts still recognize `example.test` for detecting historical source values, but the live Oracle APP customer records no longer use those addresses.

Generated addresses are fictional contact placeholders, not verified inboxes. The frontend marks customer email and phone values `sample; unverified` wherever they are presented in customer management and POS. Empty values display as pending verification. The customer form explains that formatting validation does not confirm ownership. The case-insensitive unique index `APP_UQ_CUSTOMER_EMAIL_CI` remains in place.

The 97 retained phone values match the approved fictional phone-number seed list and passed `libphonenumber-js/max` validation for their stored country; this is format validation, not customer verification. The other 143 phone values remain `NULL`; no numbers were generated. Country, city, and address values were preserved because no authoritative geography source was available.

Product display names use only existing English `COMMODITY` and `UNIT_OF_MEASURE` values (for example, `Wheat flour (kg)`). No unsupported qualifier such as “Premium” was added. Existing brand is preserved and is shown beside product names in the POS search and selection controls so same-name products are distinguishable. The sales editor uses product IDs in the selector. Product IDs, category/shop relationships, SKU, barcode, brand, department, unit, description, prices, and stock stayed unchanged. Existing historical sale-detail snapshots were not rewritten.

The Oracle transformation was transactional and verified row counts, customer/product IDs, customer-reference counts, product attributes and relationships, shop/authentication/category state, email uniqueness, phone allowlist/format, and historical sale snapshots before commit. It produced a local rollback JSON snapshot:

`data/sdms-master-standardization-backup-20261212141831-a41e8da2.json`

That file contains pre-change fictional contact values and is gitignored. Do not share or commit it. If a rollback is required, first inspect the current Oracle state and run from the project root:

```powershell
node scripts/standardize_demo_master_data.cjs --rollback data/sdms-master-standardization-backup-20261212141831-a41e8da2.json
```

The rollback command requires the same Oracle environment and refuses to run if the current customer/product master fields no longer match the saved transformation output. It restores only the fields changed by the standardization operation.

## Current project structure

```text
SDMS_Desktop_App/
├── frontend/              React/Vite UI, public assets and source modules
├── backend/src/           Express API, Oracle integration, auth and chatbot
├── database/sql/          Ordered SQL/PLSQL source and migration history
├── desktop/electron/      Electron shell, preload, endpoint setup and assets
├── tests/                 Automated unit, API, Oracle rollback and Electron tests
├── scripts/               Migration, audits, test runners and data maintenance
├── data/                  Source data and local-only backups
├── docs/                  Technical and delivery documentation
├── release/               Local packaging output (not a source directory)
├── dist/                  Generated Vite build output (ignored)
├── package.json           Single root package manifest
└── package-lock.json      Single root lockfile
```

The original frontend source, public assets, Vite entry HTML, Express backend, Electron files, SQL, and tools were moved into their domain folders. Vite, Electron, npm scripts, tests, and references were updated. Empty placeholder feature folders were not created; existing frontend modules remain organized as feature-oriented source files. One root `package.json` and lockfile remain.

Run commands from the project root:

```powershell
npm install
npm run frontend:dev      # React/Vite only at http://127.0.0.1:5173
npm run backend:dev       # Express API only at http://127.0.0.1:4000
npm run desktop:dev       # backend + frontend + Electron
npm run build
node --test tests/*.test.cjs
npm run test:responsive
```

The backend uses the authorized root `.env` in local development. `.env` is excluded by `.gitignore`; `.env.example` is the only intentionally shareable template. Oracle credentials remain server-side. The directory is not currently a Git repository (`git rev-parse` reports no repository), so no staged/tracked-file or earlier-history scan can be claimed.

## Verification performed

- `npm.cmd run build` — passed with Vite 6.4.6. The generated main JS chunks remain above the configured 500 kB advisory threshold; build completed successfully.
- `node --test tests/*.test.cjs` — 56 passed, 0 failed, including deterministic bilingual sample-generation, email-uniqueness and product-label tests.
- `node scripts/audit_app_customers.cjs` — passed as a read-only audit against `SMARTDISCOUNT/XEPDB1`; reviewed all 240 customer rows and confirmed the case-insensitive unique email index. The audit does not print contact values.
- `node scripts/test_app_auth_roles_http.cjs` — passed 27 Oracle-backed role/dashboard/shop/chatbot/quote checks; Admin, Shop Manager, and Cashier authorization boundaries returned the expected 200/403 responses. No database writes were performed. Password login was not exercised by that test.
- `node scripts/test_app_oracle_api_rollback.cjs` — passed customer, product/stock, membership, category, discount policy, report, shop-scope, and role checks using a transaction that rolled back. APP table counts were unchanged; no committed test DML remains.
- `node --check scripts/standardize_demo_master_data.cjs` and `node --check backend/src/index.cjs` — passed.
- `npm run test:responsive` — blocked by Windows denying the Electron/Chromium AppContainer sandbox access to `node_modules/electron/dist`. No Windows ACL or security setting was changed.
- Project metadata — no `.git` repository exists. `.env` and the rollback snapshot match ignore rules; tracked/staged status is therefore not applicable.

## Preserved data and behavior

No customer/product primary or foreign keys changed. Customer membership/sale/discount relationships remain attached to the same IDs. Product sale-detail history remains as originally recorded. Existing APP row counts and reference counts were checked during the transactional transformation and rollback-safe API test. Existing authentication, roles, shops, authorization, Oracle business logic, POS discount calculation, stock behavior, and Dunnhumby source data were not intentionally altered.

The existing project uses the Oracle-backed APP data path; no mock fallback was introduced. Installer packaging is configured, but a fresh installer was not generated or installed in this task. A separate clean Windows environment was not used.

## Remaining limitations and next actions

1. Obtain and verify current customer contact details before treating any sample email/phone as a real contact method. 143 customers still have no phone pending confirmation.
2. Preserve the local rollback backup securely until the customer approves the transformed master data; it is not a substitute for a database backup.
3. To establish Git history safely, inspect the folder and ignore rules, then initialize locally. Do not publish until reviewing every intended file and verifying secrets are excluded.
4. Resolve the Electron sandbox ACL condition only through an authorized Windows build/test environment or approved system policy; no security bypass was applied.
5. Build and install a fresh Windows installer on that authorized environment, then test login, all roles, Oracle API, and chatbot. No installer readiness or clean-machine compatibility is claimed here.
