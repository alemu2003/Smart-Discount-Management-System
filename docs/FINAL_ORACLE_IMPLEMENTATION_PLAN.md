# SDMS Final Oracle Implementation Plan

Status: **review only; no implementation authorization implied**  
Prepared from the read-only inventory, integration review, operational schema proposal, PL/SQL design, migration recovery procedure, and integration checklist. The inventory is a snapshot from 2026-12-10 and must be refreshed read-only immediately before any future migration.

## 1. Goals and fixed boundaries

- Oracle is authoritative for operational records, dashboard aggregates, audit events, notifications, and durable operation outcomes.
- Keep historical Dunnhumby records separate from new SDMS operational records. Do not infer a `SDMS_STORES.STORE_ID` to `SDMS_SHOPS.SHOP_ID` mapping. Historical currency is unknown and stays in source units.
- Reuse `SDMS_USERS`, `SDMS_ROLES`, `SDMS_SHOPS`, and imported `SDMS_PRODUCTS`; do not recreate them. `SDMS_PRODUCTS` remains descriptive/imported data, never a sellable catalogue by itself.
- Preserve the existing Central Admin account, all usernames/passwords/password hashes, IDs and role/shop assignments, login form, bcrypt and JWT behavior, application branding, assets, navigation, chatbot, reports, Electron setup, and existing pages.
- Enforce role and shop access in Express SQL and package entry points, not just React navigation.
- Never delete, truncate, rewrite, or seed fake business data into historical or staging objects. Migration seed rows are only the approved operational currency/lock and policy defaults.
- All Oracle work in this plan requires separate explicit approval. The current task performs no DDL, DML, grant, account, source-code, build, or test action.

## 2. Current baseline and blockers

The inventory reports 24 tables, 132 columns, 56 constraints, 27 indexes, 4 existing sequences, and no triggers, PL/SQL program objects, views, or schema synonyms. Exact row counts include 276,484 `SDMS_BASKETS`, 2,595,732 `SDMS_BASKET_LINES`, 92,353 `SDMS_PRODUCTS`, 34,600,000 `SDMS_CAUSAL_PROMOTIONS`, and 36,786,524 `STG_CAUSAL_DATA`. Large counts were done as Oracle aggregates, not application fetches.

The live schema has 3 active application users (one per role) and 4 active shops. The existing audit document contains a now-stale statement that there is no Central Admin; reconcile it against the inventory before implementation. The SMARTDISCOUNT connection principal has 237 direct system privileges, including broad cross-schema DML/DDL and user-administration rights. Do not use it as the deployed application runtime.

The ten proposed operational tables are absent: customers, memberships, shop product catalogue, discount rule sets, discount rules, rule exclusions, sales, sale details, audit log, and system settings. No notification storage exists. Consequently, the current Shop Manager/Cashier endpoints cannot return operational totals, and existing Central Admin historical figures cannot be presented as current SDMS sales.

## 3. Phased implementation

### Phase 0 — Reconfirm design, inventory and approvals

**Scope/files:** Read-only Oracle metadata; `docs/ORACLE_DATABASE_INVENTORY.md`; `docs/ORACLE_INTEGRATION_REVIEW.md`; `docs/central_admin_operational_schema.sql`; `docs/PLSQL_OPERATIONAL_DESIGN.md`; `docs/OPERATIONAL_MIGRATION_RECOVERY.md`; `docs/INTEGRATION_CHECKLIST.md`.

**Work and dependencies:**

1. Refresh all table/column/constraint/index/sequence/object/privilege inventories and exact counts with the migration operator immediately before any change. Record the database/schema/service, timestamp, and checksum; do not read large table contents.
2. Resolve stale documentation, confirm all 12 proposed new tables and every named constraint/index/sequence, and update migration preflight, recovery, postflight, and checklist. The current SQL file covers only 10 tables and 8 sequences; the notification addition needs `SDMS_NOTIFICATIONS`, `SDMS_NOTIFICATION_RECIPIENTS`, and `SEQ_SDMS_NOTIFICATIONS` (the recipient table can use the notification/user composite key).
3. Finalize constraint names, notification retention, shared settings keys, runtime principal design, API grants, account-management/auth package boundary, and operational currency policy before any DDL.
4. Establish an isolated Oracle 21c XE test schema/database restored from a verified backup or created specifically for integration. Production rows are not test fixtures.

**Risks/safeguards:** Existing names may have changed since the snapshot; a collision or drift stops the plan. No automatic object rename, drop, or repair. Confirm backup restoration separately.

**Acceptance:** Read-only preflight has no unexpected collisions; migration and API mapping match actual objects; proposed schemas and permissions receive approval; isolated test target is available.

**Rollback/recovery:** No data change exists in this phase. Revise the proposal and repeat read-only inventory as needed.

### Phase 1 — Establish least-privilege runtime identity

**Objects/files:** Proposed new Oracle principal (working name `SDMS_RUNTIME`); grants to packages and read-only source tables; deployment secret configuration (server environment, never frontend or committed files); `backend/src/index.cjs` pool configuration.

**Approach:**

- Keep SMARTDISCOUNT as owner/administrative account and do not revoke or weaken its current privileges or change its credentials. Use it only for approved schema-owner work, not normal Express traffic.
- Create a separate runtime principal with `CREATE SESSION` only and no `CREATE TABLE`, `CREATE ANY`, `ALTER ANY`, `DROP ANY`, `GRANT ANY`, user-management, or unlimited-tablespace privileges. It should own no application tables and need no object-creation quota.
- Grant `EXECUTE` only on finalized API packages. Use package cursors for operational/users/shops/reports where practical; do not grant direct DML on operational tables. If direct reads remain for approved endpoints or the chatbot, grant object-level `READ` only on the required allowlisted objects, never `SELECT ANY TABLE`; API and SQL validation must still enforce role/shop scope because object-level grants do not give row-level isolation.
- Historical read-only grants should be limited to tables actually used by approved endpoints, currently `SDMS_BASKETS`, `SDMS_BASKET_LINES`, `SDMS_PRODUCTS`, and `SDMS_HOUSEHOLDS`. Add `SDMS_STORES` only if an approved feature needs it and without inferring store/shop equivalence. Grant no DML on imported or staging tables.
- Do not grant direct `SELECT` on `SDMS_USERS` if safe auth/user packages can provide required columns. Login still uses Node bcrypt and JWT; a narrowly scoped auth routine may return a stored hash to backend memory only so Node can compare it, but must not return it to API clients or logs. The authenticated server identity supplies user/role/shop scope.
- Add narrowly scoped definer-rights metadata/status routines for table readiness and chatbot schema metadata if the runtime principal has no direct object privilege for a table. Do not assume that `USER_TABLES` or other `USER_*` views will show SMARTDISCOUNT objects after cutover.
- Grant package `EXECUTE` for operational writes and reads, plus only needed dashboard/report read access. Deny direct runtime DML on discount and sale tables so package serialization and sole-sale-writer rules cannot be bypassed. Give the runtime principal only narrow `SDMS_USERS` authentication/profile operations through approved routines; do not expose general user table writes.
- Store the new runtime credential in an approved OS secret store/deployment environment. Never print it or put it in Vite variables, source files, logs, test output, or documentation.

**Dependencies:** Final package APIs and exact SQL access list must be established before the final grant script. A runtime account may be provisioned with no application-object privileges before packages compile, then receive exact grants after postflight.

**Risks/safeguards:** The current app performs direct DML in Express. Switching to the least-privilege account before those paths are refactored would break operations. Do not cut over until package calls and all needed reads pass under the runtime principal. Do not fall back to the owner account on an error.

**Acceptance:** Query and package smoke tests succeed using the runtime principal; direct DML/DDL attempts against operational, history, and staging tables fail; account permissions do not alter or replace the owner account.

**Rollback:** Revoke only the new runtime grants or lock the new runtime principal if its permissions are wrong. Keep the account/schema objects for review; do not drop them. Leave the prior admin principal unchanged. If the app cannot safely run with the restricted principal, disable affected features rather than restoring broad owner credentials.

### Phase 2 — Finalize additive operational and notification migration

**Objects/files:** Update and review `docs/central_admin_operational_schema.sql`, `docs/OPERATIONAL_MIGRATION_RECOVERY.md`, and `docs/INTEGRATION_CHECKLIST.md`. No SQL execution in this phase.

**Ten existing proposed operational tables, creation order and relationships:**

1. `SDMS_CUSTOMERS`: customer identity/contact/status; no historical household/customer mapping.
2. `SDMS_MEMBERSHIPS`: customer and shop FKs; membership dates/status.
3. `SDMS_PRODUCT_CATALOG`: shop-scoped sellable item, required nonnegative/valid unit price, explicit `TRACK_INVENTORY`, required quantity if tracking and null quantity if not. Optional source product FK to imported `SDMS_PRODUCTS`; preserve a name/description snapshot.
4. `SDMS_DISCOUNT_RULE_SETS`: global or shop scope, type, effective dates, version/status.
5. `SDMS_DISCOUNT_RULES`: child rows in a rule set with checked tier/rate fields.
6. `SDMS_DISCOUNT_RULE_EXCLUSIONS`: rule-to-catalogue-product relationship; composite uniqueness and FKs; validate the product belongs to the applicable shop/scope.
7. `SDMS_SALES`: one operational header referencing shop, authenticated cashier, optional customer, currency, totals and selected discount provenance. Unique `(SHOP_ID, CLIENT_TRANSACTION_ID)` plus request hash supports idempotency.
8. `SDMS_SALE_DETAILS`: sale/product line snapshots, quantity, amount, exclusion/discount provenance and FKs.
9. `SDMS_AUDIT_LOG`: append-only operational/security activity, safe actor/role/shop/entity/status metadata and indexes.
10. `SDMS_SYSTEM_SETTINGS`: allowlisted shared settings, including currency and a row used as the global discount-publication mutex.

**Two additional proposed notification tables:**

- `SDMS_NOTIFICATIONS`: notification ID, type, severity, title, sanitized message, source, actor, optional shop/entity, operation status, optional ORA code, created/resolved timestamps and resolution metadata. FK to existing actor/shop records; checks for allowed type, severity, status; indexes by shop/time and time. It must not store SQL text, bind values, credentials, hashes, JWTs, secrets, or unnecessary PII.
- `SDMS_NOTIFICATION_RECIPIENTS`: FK to notification and user; composite PK `(NOTIFICATION_ID, USER_ID)`; per-user `READ_AT` and optional acknowledgement. Index `(USER_ID, READ_AT, NOTIFICATION_ID)`. This makes unread state user-specific. Backend determines recipients; browser clients cannot choose recipients or mark another user's rows read.

The two notification tables do not replace the audit log. Audit is evidence of an operation; notification rows are display messages with per-user read state.

**Constraints and defaults to retain:** Preserve the reviewed PK/FK/unique/check/index definitions and dependency order in the current migration. Initialize only the approved operational currency setting and global lock row. The current proposal seeds exactly one active unbounded global membership set with five exact tiers: 0–5 months/0%, 6–11/1%, 12–23/2%, 24–35/3%, 36–999/4%. No sale history or historical currency is seeded. No shop-specific override is seeded.

**Dependencies/order:** Sequence objects first; customers/memberships/catalogue; rule sets/rules/exclusions; sales/details; audit/settings; notifications/recipients; indexes/remaining constraints; seed DML last in its documented single transaction. Notification recipients depend on users; notification base rows depend on users/shops; audit/settings and sale foreign keys must match the reviewed SQL. Reconcile exact ordering with Oracle FK creation in the script.

**Risks/safeguards:** The current DDL does not contain the notification tables/sequence. Expand the guard to every table, sequence, constraint, index, trigger, and object name the scripts will create. Inspect all references against the live schema. Use an isolated restored copy to run SQL syntax and postflight checks. DDL auto-commits; it is not transactionally reversible.

**Acceptance:** A reviewed script has no destructive statements and is additive. In a disposable clone it creates all 12 tables, named objects, defaults and exactly the intended seed records; recovery continuation can distinguish MATCH/MISSING/DRIFT/CONFLICT; postflight verifies columns, PK/FK/unique/check constraints, indexes, sequences, settings, notification objects and five tiers. Historical/staging exact counts and samples remain unchanged.

**Rollback/recovery:** Never promise a DDL rollback. Stop on first error. Preserve SQL spool/checksum and backup. Inventory each planned name read-only and classify it. Preserve MATCH; prepare a reviewed continuation for MISSING in dependency order; stop on DRIFT/CONFLICT. Do not drop, truncate, rename, or repair objects in place. If seed DML did not commit, inspect then retry only exact missing seed rows; if any seed differs, stop. Keep the app feature-disabled until postflight passes. Restore a backup only under a separately approved recovery decision because restore can overwrite later valid changes.

### Phase 3 — Implement and compile PL/SQL contracts

**Objects/files:** PL/SQL source scripts to be added/reviewed; `docs/PLSQL_OPERATIONAL_DESIGN.md`; only after schema Phase 2 succeeds.

**New versioned source files proposed (not present yet):** `db/packages/01_functions.sql`, `02_pkg_sdms_auth.sql`, `03_pkg_sdms_users.sql`, `04_pkg_sdms_shops.sql`, `05_pkg_sdms_membership.sql`, `06_pkg_sdms_catalog.sql`, `07_pkg_sdms_discount.sql`, `08_pkg_sdms_sales.sql`, `09_pkg_sdms_reports.sql`, `10_pkg_sdms_notifications.sql`, `11_pkg_sdms_settings.sql`, `12_pkg_sdms_schema_info.sql`, and `13_audit_triggers.sql`; plus `db/grants/01_sdms_runtime_grants.sql`. Exact filenames can be approved before implementation, but every object stays independently reviewable and ordered.

**Functions:** `FN_COMPLETED_MONTHS`; `FN_MEMBERSHIP_DISCOUNT`; `FN_CALCULATE_DISCOUNT`; `FN_CALCULATE_FINAL_TOTAL`.

**Packages/procedures:**

- `PKG_SDMS_USERS`: user metadata/role/shop/status procedures. Bcrypt hashing and JWT creation/validation remain in Node. Any hash input is Node-generated and never included in audit snapshots or results.
- `PKG_SDMS_AUTH`: narrow `GET_LOGIN_RECORD`, `RECORD_LOGIN_FAILURE`, `RECORD_LOGIN_SUCCESS`, `UPDATE_PASSWORD_HASH`, and `UPDATE_PROFILE` routines so Node can continue bcrypt comparison/hash generation and JWT creation without general `SDMS_USERS` DML. Any password hash returned to Node is backend-only and must not be logged or returned to the renderer.
- `PKG_SDMS_SHOPS`: `CREATE_SHOP`, `UPDATE_SHOP`, and `DEACTIVATE_SHOP` with FK and active-user/catalogue checks.
- `PKG_SDMS_MEMBERSHIP`: customer registration/update and membership register/renew/status/lookup.
- `PKG_SDMS_CATALOG`: `CREATE_CATALOG_PRODUCT`, `UPDATE_CATALOG_PRODUCT`, `DEACTIVATE_CATALOG_PRODUCT`, and authorized catalogue lookup with required price and inventory mode.
- `PKG_SDMS_DISCOUNT`: draft/replace complete rule sets, exclusions, validate/publish/deactivate, effective set lookup.
- `PKG_SDMS_SALES.PROCESS_SALE`: only operational sale writer; input includes client transaction UUID and canonical SHA-256 request hash; no internal COMMIT.
- `PKG_SDMS_REPORTS`: aggregate/trend/product/membership/customer report cursors with authorized scope.
- Add `PKG_SDMS_NOTIFICATIONS`: safe event creation, current-recipient list/count, mark-current-user-read, and history queries. It derives recipient/scope checks from trusted actor identity and never accepts arbitrary frontend recipient lists.
- Add `PKG_SDMS_SETTINGS`: read/update allowlisted shared settings only. `PKG_SDMS_SCHEMA_INFO` exposes only approved readiness/column/constraint metadata for accessible application tables; chatbot metadata excludes sensitive column names/data and owner identity is explicit. If the chatbot's validated SQL path cannot safely operate with reviewed read grants, add a narrowly scoped `PKG_SDMS_CHATBOT` query contract rather than broadening privileges.

**Discount policy:** A publication locks the shared `DISCOUNT_GLOBAL_LOCK` row before shop locks (shops ascending ID); validates complete sets and date overlaps transactionally; enforces at most one active overlapping set per `(type, scope)`. Global and shop scopes may overlap; a complete shop override takes precedence for the entire applicable period, otherwise use the global set. Never merge partial tiers or consult legacy rules. Membership tiers and SALE sets must be complete and valid; rates are 0–100. If an active member has no valid effective shop/global membership set, reject the sale clearly instead of silently applying zero. Exclusions apply against active catalogue products and eligible line totals.

**Sale workflow:** Node authenticates the user; package revalidates active user/role/shop and actor permissions; package checks idempotency key/hash; locks active catalogue rows in stable order; validates price, quantity, stock and customer; reads currency setting; selects one discount set by the approved precedence; saves header, line snapshots, discount provenance, stock decrement and audit within one transaction/savepoint; verifies line/header reconciliation; returns receipt without commit. Express reads receipt details on the same connection and is the sole commit/rollback owner. Repeated same key/hash returns the original receipt; same key/different hash conflicts. Any validation/write failure rolls back the full operation.

**Trigger policy:** No trigger is required on the new operational tables when all application writes go through the audited packages; package audit writes are authoritative and transactional. Do not add triggers to imported or staging tables. If separately approved direct owner-side changes to `SDMS_USERS` must also be captured, add only `TRG_SDMS_USERS_AUDIT` after `SDMS_AUDIT_LOG`; it records an event and safe actor/row identifiers, never old/new `PASSWORD_HASH`, credentials, tokens, or secrets. For those account fields, choose either trigger or package audit, not both. DDL auditing remains out of scope; no DDL trigger or broad database auditing without a separate approval.

**Thin compatibility:** Keep built-in scalar, CLOB JSON, scalar OUT and `SYS_REFCURSOR` contracts from `PLSQL_OPERATIONAL_DESIGN.md`; test with the installed node-oracledb Thin driver. Verify CLOB string binding, IN/OUT bind direction/types/sizes, cursor fetch/close, null handling, savepoint rollback, and connection ownership. Package code does not commit.

**Risks/safeguards:** Invalid compiled objects cannot be used; do not grant runtime execution until status/contract checks pass. Avoid function/package hidden DML or autonomous transactions in sale/discount code.

**Acceptance:** All package/function/trigger objects compile VALID; direct call contract tests pass under the runtime principal; lock concurrency, precedence, missing membership rules, exclusions, stock, duplicate request and rollback behave as specified; audit contains no secret values.

**Rollback:** Do not drop packages or tables. Revoke runtime EXECUTE or disable the related application feature; repair with reviewed `CREATE OR REPLACE` source and recompile. Re-run object validity and integration checks before restoring access.

### Phase 4 — Refactor Express APIs, dashboard SQL, operation results and errors

**Files:** `backend/src/index.cjs`, `backend/src/roleAccess.cjs`, `backend/src/chatbot.cjs` only if allowlists/schema handling require it, new package-call/service modules as needed, and backend integration tests. Preserve route names where possible.

**Runtime-schema compatibility:** The current backend's `tableExists()` queries `USER_TABLES`, and dashboard chatbot metadata reads `USER_TAB_COLUMNS`, `USER_CONSTRAINTS`, and `USER_CONS_COLUMNS`. These views describe the authenticated schema, not SMARTDISCOUNT, once a separate runtime principal is used. Replace readiness checks with a narrow `PKG_SDMS_SCHEMA_INFO` contract or explicit `ALL_TABLES`/`ALL_TAB_COLUMNS`/`ALL_CONSTRAINTS`/`ALL_CONS_COLUMNS` queries filtered to `OWNER='SMARTDISCOUNT'` and only approved names. Qualify application table and package names with `SMARTDISCOUNT.` in runtime SQL (or prove per-connection schema initialization, while still fixing `USER_*` queries). Changing `CURRENT_SCHEMA` never grants object privileges. Test this on the actual restricted principal before cutover.

**Dashboard/data endpoints:**

- Keep `GET /api/admin/dashboard` Central Admin only; aggregate global shops/users/users-by-role, operational customers/memberships/catalogue/rules/sales and recent activity/notification summaries from actual tables. Historical basket/product aggregates remain separate and explicitly source-unit. Aggregate in SQL; never load millions of lines into Node.
- Keep `GET /api/dashboard` for Shop Manager/Cashier. Resolve identity from current database user data after JWT validation. Derive shop ID from that data; do not trust query/body role or shop parameters. Every operational aggregate has `SHOP_ID=:authenticatedShopId`; Cashier sales additionally have `CASHIER_USER_ID=:authenticatedUserId`. Cashier products/catalogue may include all active sellable items in assigned shop; customer lookup must be limited to the shop relationship authorized by policy; membership response exposes only fields required for POS.
- Continue paginated resource/report routes. Avoid filters by shop display name; bind IDs. Admin reports may aggregate across shops; managers see assigned shop only; cashier reports allow only approved sales/payment types and own cashier rows. Preserve independent historical-only endpoints.
- A failed/missing table is a clear unavailable/schema error, never a fabricated zero. A completed COUNT query returning zero is a valid empty state. Connection, SQL and authorization errors remain errors, not empty lists.

**Sales, catalogue, memberships, discount, shops and users:**

- Refactor `POST /api/shop/sales` to call only `PKG_SDMS_SALES.PROCESS_SALE`; remove all duplicate sale inserts, line inserts, discount decisions and stock writes from Express. Keep its current endpoint and POS contract compatible where safe; add the idempotency key/hash required by the package.
- Route complete discount-set and exclusion writes through `PKG_SDMS_DISCOUNT`; disable legacy `SDMS_DISCOUNT_RULES` direct writes and report a clear deprecation/validation response where required. Keep one authoritative publication workflow.
- Update catalogue APIs/forms for required active catalogue entry, unit price and explicit inventory state; imported descriptions are copied as snapshots and imported products remain read-only.
- Route customer/membership and account metadata writes through their package operations; preserve bcrypt/JWT in Node. Protect shop deletion/reassignment via FK checks and package validation.
- Keep all existing endpoints, including auth, reports, historical records, chatbot and health, unless a documented compatibility deprecation is approved.

**Notifications, audit and operation responses:**

- Add `GET /api/notifications?scope=unread|history&page=&pageSize=`, `GET /api/notifications/unread-count`, and `PATCH /api/notifications/:id/read`. Scope each query to the authenticated notification recipient; for shop events validate the assigned shop. Add `GET /api/admin/audit` for authorized Central Admin and a separately scoped shop activity endpoint only if needed by the approved pages.
- Normalize successful mutation responses with actual `rowsAffected`/stored IDs, status and a message generated only after commit: e.g. “1 row inserted.”, “1 row updated.”, “0 rows updated.”, “Transaction committed.” Do not report success on a package return before Express commit. For a sale, show actual receipt ID and totals from Oracle.
- Map actual driver error codes (e.g. ORA-00001, ORA-02291) to suitable HTTP status and safe message. Preserve the original ORA code for authorized administrators. Do not return SQL text, bind values, stack traces, password hashes, tokens, or connection strings.
- Add operation audit and successful operation notification in the business transaction when the notification is required. For a failed operation, rollback first, then attempt a sanitized error event using a separate connection/transaction if Oracle remains reachable. If Oracle is unavailable, explicitly say the error could not be persisted; Oracle cannot durably record an outage in itself. No localStorage fallback may claim persistence.
- Error persistence must not turn an already committed sale into a reported failed sale. Use idempotent sale reference/retry behavior and define event delivery/order before rollout.

**Settings and chatbot:**

- Add Central Admin-only read/update access for an allowlist of shared settings such as operational currency; do not create general settings DML. Keep theme, layout, and device preferences local. Currency on a saved sale comes from its stored currency code; historical amounts remain source units.
- Preserve current Ollama chatbot and auth path. Keep its approved table/column and role scopes current; exclude notification messages, credentials and sensitive columns from model context unless separately approved.

**Acceptance:** Endpoint snapshots equal direct Oracle SQL aggregates; Central Admin and shop-role HTTP checks pass; CRUD responses match `rowsAffected`; error codes preserved safely; dashboards refresh only after committed changes and use explicit loading/error/empty states; current chatbot/auth/report endpoints still work.

**Rollback:** Deploy behind configuration/feature gates and keep a versioned last-good application build. Disable only the new endpoint/feature when contract tests fail. Do not point the application back to the broad owner account. Keep additive database objects and data; fix forward or serve verified read-only pages through the restricted account.

### Phase 5 — Frontend dashboards, notification center and operation messages

**Files:** `frontend/src/App.jsx`, `frontend/src/api.js`, `frontend/src/SalesPOS.jsx`, `frontend/src/Reports.jsx`, `frontend/src/reports.js`, `frontend/src/discounts.js`, `frontend/src/styles.css`; tests. No logo/assets or Electron configuration replacement.

**Work:**

- Bind every Central Admin card/chart/table to the relevant API result; show imported data and operational sales as separate sections/labels. Render sales/revenue grouped by stored `CURRENCY_CODE`; do not sum unlike currencies. Never label imported historical amounts RWF.
- Bind Manager figures/tables to assigned shop results. Bind cashier totals to that cashier and assigned shop; catalogue/customer/membership data uses only permitted scope. Add a clear empty state when a table exists and query returns no rows; show unavailable/error when it does not.
- Remove local/mock business metrics if any are found during the implementation pass. Keep localStorage only for interface preferences and emoji recents, never operational data or notification status.
- Add the notification center at the top of the existing app content, preserving the layout and brand. Load Oracle unread count/history, per-user mark-read, paginated history, loading/empty/error behavior; render errors red and distinguish warnings/info/success with current visual language. Remove static bell dot and hardcoded “all caught up.”
- Show database operation messages at the top based on committed server responses and actual row counts. Do not show success for an empty/failed result. Keep functional toasts/receipt behavior where useful, but make database outcome content truthful.
- On login, page focus/change, and after successful mutations, fetch the relevant dashboard/resources/notifications. If periodic refresh is needed, use a modest interval with cleanup and avoid duplicate concurrent fetches.
- Update POS discount preview to reflect Oracle policy but treat server-calculated amount as authoritative. Active member with absent/invalid effective membership policy is a blocking error, not “0%”. Show operational currency from persisted sale response/settings.

**Acceptance:** Existing layout, login, navigation, logo/assets, chatbot, reports and Electron startup remain intact; all displayed figures/data have an API/Oracle source; role-specific pages and notifications show correct scope; no mock/localStorage business values; error/success visual states are accessible and readable.

**Rollback:** Revert only the frontend release to the last tested version while retaining additive Oracle objects. Keep API response compatibility across both frontend builds. Hide a failing UI feature without inventing fallback values.

### Phase 6 — Authenticated API, Oracle, isolation and recovery testing

**Files:** `tests/*`, test-only configuration and isolated Oracle test schema; `docs/INTEGRATION_CHECKLIST.md`; no production fake data.

**Test matrix:**

- Authenticate through the existing login for Central Admin, Shop Manager and Cashier in an isolated test environment using protected test credentials; send actual JWTs to HTTP endpoints.
- Verify the existing Central Admin still logs in with its existing credentials and resolves to the same USER_ID/role/shop assignment; do not reset or rewrite credentials/hash during tests.
- Central Admin: dashboard system-wide; shops/users/roles, operational and historical data, audit and notifications; receives forbidden response on non-admin operations only as policy specifies.
- Manager: own assigned shop aggregates and pages; explicitly attempt a different shop ID in route, query, body and resource ID and confirm denied/not found with no leaked values. Manager cannot access Central Admin-only user/system endpoints.
- Cashier: own transactions and assigned-shop catalogue, permitted customer/membership lookup, notifications; attempts other cashier's sale, another shop, discount/user administration, audit/global report endpoints and unsupported report type are denied.
- Compare every dashboard aggregate with the matching SQL query on the same snapshot. Test genuinely empty tables as zero/empty and missing table/database outage as clear error. Ensure no database error converts to a successful response.
- Pagination on large imported tables; aggregate dashboard performance over 2.6M basket lines without fetching them into Node. Avoid full reads of the 34.6M causal table.
- CRUD insertion/update/soft-delete semantics and actual affected-row counts; duplicate/unique/FK/check errors; zero-row update/delete; commit failure; rollback; persisted success/error notifications; app restart notification persistence.
- Discount tests: exact tiers/ranges; global default; full override precedence; overlapping interval rejection; simultaneous global/shop publication lock; exclusions; active member with no applicable set rejects.
- Sales: active shop/cashier/catalogue validation; price/stock mode; insufficient stock; stock race; currency setting; exact header/line totals; stored provenance; duplicate key/same hash retry; duplicate key/different hash conflict; any failure rolls back header, lines, stock, audit and in-transaction success notification.
- Audit/notification content tests assert absence of password, password hash, token, secret, SQL text and bind values. Test simulated Oracle down: clear non-persisted message, no success claim, app remains usable.
- Run `node --check backend/src/index.cjs`, package/route tests, authenticated HTTP integration suite, and `npm.cmd run build` before release. These are future tasks, not performed for this plan.

**Acceptance:** All tests pass against isolated Oracle and the actual Thin driver; role/scope denials are proven over HTTP; dashboard numbers reconcile to SQL; no production fixture was inserted; existing authentication and UI smoke checks pass.

**Rollback:** Stop rollout on any data leak, mismatched aggregate, non-atomic sale, inaccurate message, or auth regression. Disable affected feature, preserve test/run logs, restore last-good code and fix forward. Never reset production credentials or manipulate historical rows to get a test to pass.

### Phase 7 — Controlled rollout and post-deployment verification

**Files/objects:** Approved scripts and runtime deployment config; all previous files; runbook and checklist evidence.

**Work:** Start with read-only dashboards and a small authorized test cohort. Enable catalogue/membership/discount management only after rules and sellable product rows have been legitimately loaded by authorized business users. Enable POS last. After each staged change, verify package object validity, API health, dashboard SQL, scoped access, notification persistence and exact operation messages. Repeat postflight after each migration phase and keep checksummed output. Monitor Oracle pool and query latency; use bounded pagination and aggregate SQL.

**Acceptance:** All 12 operational/notification tables and approved constraints/indexes/sequences exist and validate; packages/functions/approved trigger compile; settings and five-tier set match policy; historical/staging counts and source values are unchanged; authenticated three-role HTTP suite passes; sales reconciliation and notification/audit checks pass; build succeeds.

**Rollback:** Disable newly enabled write paths in configuration and keep known-good read-only paths. Revoke only runtime grants for affected feature packages if necessary. Do not drop objects or restore a broad owner login. Use the recovery procedure for partial DDL and preserve all records.

## 4. Proposed API endpoint inventory after implementation

Keep existing route contracts where possible; add only the needed scoped APIs:

| Endpoint | Authorization and data behavior |
|---|---|
| `GET /api/admin/dashboard` | `CENTRAL_ADMIN`; aggregate system-wide operational data and separately labeled historical source data |
| `GET /api/dashboard` | `SHOP_MANAGER` or `CASHIER`; identity-derived shop; cashier aggregates add identity-derived cashier ID |
| `GET /api/shop/resources/:resource` | Existing page resources; shop/cashier predicates injected from authenticated user; paging enforced server-side |
| Existing `/api/admin/*` CRUD and `/api/users*` | Central Admin authorization; route through packages; return actual committed row/result data |
| `POST /api/shop/sales` | Manager/cashier sale actor as approved; one call to `PROCESS_SALE`; Express commits/rolls back |
| `GET /api/reports` | Role-allowlisted types, ID-based shop/cashier scope, currency-aware operational results; historical reports remain separate |
| `GET /api/notifications?scope=&page=&pageSize=` | Only current user's recipient rows, with shop scope validated against current DB identity |
| `GET /api/notifications/unread-count` | Count current authenticated user's unread recipients only |
| `PATCH /api/notifications/:id/read` | Mark only a notification recipient row for current authenticated user |
| `GET /api/admin/audit` | Central Admin only; paginated, safe audit fields |
| `GET /api/shop/activity` (if approved) | Assigned-shop recent activity; cashier limited to own activity where event policy requires |
| `GET/PUT /api/admin/settings` (if approved) | Central Admin; strict allowlist for shared operational settings, never generic SQL or DDL |
| Existing `/api/auth/*`, `/api/chatbot/*`, `/api/health` | Preserve login, bcrypt/JWT, chatbot and health behavior; update only compatible database access if needed |

No general SQL execution, schema editing, or DDL endpoint is proposed.

## 5. Recovery principles across phases

1. Take and verify a backup before any target DDL; capture script checksum, output, connection target and checkpoint.
2. Separate additive DDL from DML seed transactions and application deployment. Oracle DDL auto-commits, so a failed migration is a partial state, not a rolled-back transaction.
3. Stop on any DDL error. Never rerun the original script blindly. Read-only inventory every planned named object and seed; classify MATCH/MISSING/DRIFT/CONFLICT.
4. MATCH objects are retained; MISSING statements may be assembled into a reviewed continuation; DRIFT/CONFLICT blocks execution pending a separately reviewed reconciliation. No destructive repair.
5. Keep new API features disabled until DDL postflight and package validity pass. A database outage must never result in fake zeroes or success messages.
6. Application rollback means deploy prior compatible code/disable a feature, not remove schema. Runtime rollback means revoke/lock only the new runtime principal’s specific grants/account, never mutate the existing administrative identity.
7. If a transaction/notification fails, return the original operation status. For committed operations, use idempotent receipts and don't tell the client that an already committed sale failed. If failure storage cannot be reached because Oracle is down, say it was not persisted.
8. Any database restore is a separate DBA-approved disaster-recovery action; it is not a routine migration rollback and must account for writes after the backup.

## 6. Decisions requiring explicit approval

1. **Schema execution:** Approve or reject adding the ten operational tables and two notification tables; authorize a named DBA/operator, target, maintenance window, backup and recovery approach.
2. **Runtime principal:** Approve creation of a distinct least-privilege runtime database user (proposed `SDMS_RUNTIME`), credential storage, exact package/read grants, and application cutover. This does not change the existing SMARTDISCOUNT account or any SDMS application account.
3. **Currency:** Confirm `RWF` remains the initial currency for new operational sales only. Historical amounts stay source units and are never relabeled.
4. **Discount defaults:** Confirm the five global membership tiers listed above as the only initial global default and confirm that missing effective rules reject active-member sales. Confirm no shop overrides are automatically seeded.
5. **Notification recipients and retention:** Confirm Central Admin system-wide visibility, shop-scoped manager visibility, cashier own/assigned-shop visibility, per-user read receipts, retention/archive duration, and which successful operations generate notifications.
6. **Database outage policy:** Confirm that when Oracle is unavailable the app displays an explicit unpersisted error and does not queue to localStorage or claim Oracle persistence. Any durable out-of-band queue is a separate architecture and approval.
7. **Audit scope:** Confirm listed account/customer/membership/catalogue/discount/sale/shop/settings/security events and whether password-change events record only that a change occurred. No credentials, hashes or secret values are stored.
8. **Compatibility and release:** Approve staged endpoint/frontend rollout, test environment and test fixtures, and the rule that production write features remain disabled until HTTP role/isolation, transaction, reconciliation, and build checks pass.

## Stop point

This plan is the complete review deliverable. It has not executed SQL, changed Oracle, edited application source, changed records/accounts/grants, run migrations, or run application tests/builds. Implementation and any schema migration require explicit approval of the applicable decisions above.
