# SDMS Oracle integration review and proposal

Review date: 2026-12-10. The application source was inspected and the SMARTDISCOUNT schema was queried read-only using the current application's Oracle configuration. No Oracle writes, schema changes, historical edits, or staging edits were made. The complete dictionary snapshot is in [ORACLE_DATABASE_INVENTORY.md](ORACLE_DATABASE_INVENTORY.md).

## A. Verified live Oracle state

The connected schema was `SMARTDISCOUNT` on the configured Oracle 21c XE / XEPDB1 target. Exact `COUNT(*)` queries were run for each table. Data rows were not fetched for counts. Two large table counts (34.6 million and 36.8 million) completed as server-side aggregates.

| Object group | Live result |
|---|---|
| Tables / columns | 24 tables, 132 columns |
| Constraints / indexes | 56 enabled and validated constraints; 27 valid indexes |
| Sequences | 4, including three Oracle identity backing sequences and `SEQ_CAUSAL_PROMOTION_ID` |
| Triggers / functions / procedures / packages / views / schema synonyms | None found in the SMARTDISCOUNT `USER_*` views |
| Operational identity | `SDMS_USERS`, `SDMS_ROLES`, `SDMS_SHOPS` exist |
| App accounts | 3 active accounts: one `CENTRAL_ADMIN`, one `SHOP_MANAGER`, one `CASHIER`; IDs and usernames omitted here |
| Shops | 4 active shops |
| Proposed operational tables | None of the ten tables in the current migration proposal exist |
| Notification storage | No notification or notification-recipient table exists |
| SMARTDISCOUNT direct system privileges | 237 visible in `USER_SYS_PRIVS`, including high-impact `ANY TABLE` DML/DDL, user administration, grants and `UNLIMITED TABLESPACE` privileges |

The database login currently used by the application is the SMARTDISCOUNT schema account with very broad direct privileges. Frontend/backend role checks do not restrict the authority of that Oracle account. Plan a separate least-privilege runtime principal after approval; do not change grants as part of this read-only review.

### Exact current Central Admin dashboard values checked against Oracle

The same aggregate expressions used by `GET /api/admin/dashboard` were executed directly in Oracle on 2026-12-10:

| Dashboard value | SQL source | Oracle result |
|---|---|---:|
| Registered shops | `SELECT COUNT(*) TOTAL, SUM(CASE WHEN STATUS='ACTIVE' THEN 1 ELSE 0 END) ACTIVE, SUM(CASE WHEN STATUS='INACTIVE' THEN 1 ELSE 0 END) INACTIVE FROM SDMS_SHOPS` | 4 total, 4 active, 0 inactive |
| Accounts | `SELECT COUNT(*) TOTAL, SUM(CASE WHEN STATUS='ACTIVE' THEN 1 ELSE 0 END) ACTIVE FROM SDMS_USERS` | 3 total, 3 active |
| Users by role | `SELECT R.ROLE_CODE, R.ROLE_NAME, COUNT(U.USER_ID) TOTAL, SUM(CASE WHEN U.STATUS='ACTIVE' THEN 1 ELSE 0 END) ACTIVE FROM SDMS_ROLES R LEFT JOIN SDMS_USERS U ON U.ROLE_ID=R.ROLE_ID GROUP BY R.ROLE_CODE,R.ROLE_NAME ORDER BY R.ROLE_CODE` | 1 active user in each of the three roles |
| Imported products | `SELECT COUNT(*) TOTAL FROM SDMS_PRODUCTS` | 92,353 |
| Historical imported baskets / value / discounts | `SELECT COUNT(DISTINCT B.BASKET_ID) TRANSACTIONS, NVL(SUM(L.SALES_VALUE),0) REVENUE, NVL(SUM(-NVL(L.RETAIL_DISC,0)-NVL(L.COUPON_DISC,0)-NVL(L.COUPON_MATCH_DISC,0)),0) DISCOUNTS FROM SDMS_BASKETS B JOIN SDMS_BASKET_LINES L ON L.BASKET_ID=B.BASKET_ID` | 276,484 baskets; 8,057,463.08 sales value; 1,448,522.19 discounts, all in unlabelled source units |

The ten queried operational table names were absent from `USER_TABLES`: `SDMS_CUSTOMERS`, `SDMS_MEMBERSHIPS`, `SDMS_PRODUCT_CATALOG`, `SDMS_DISCOUNT_RULE_SETS`, `SDMS_DISCOUNT_RULES`, `SDMS_DISCOUNT_RULE_EXCLUSIONS`, `SDMS_SALES`, `SDMS_SALE_DETAILS`, `SDMS_AUDIT_LOG`, and `SDMS_SYSTEM_SETTINGS`. Therefore there are currently no Oracle operational sales, customers, memberships, shop catalogues, discounts, audit records, shared settings, or notification records available to show. This is a schema absence, not a zero-valued business total.

Read-only identity query `SELECT U.USER_ID,R.ROLE_CODE,U.SHOP_ID,S.SHOP_NAME,U.STATUS FROM SDMS_USERS U JOIN SDMS_ROLES R ON R.ROLE_ID=U.ROLE_ID LEFT JOIN SDMS_SHOPS S ON S.SHOP_ID=U.SHOP_ID ORDER BY U.USER_ID` returned user 1 as active `CENTRAL_ADMIN` with no shop, and active `SHOP_MANAGER` and `CASHIER` accounts (users 41 and 42) assigned to shop 6 (`simba supermarket`). This confirms live account scope records. It does not substitute for HTTP permission tests; operational shop-resource endpoints cannot return data while their base operational tables are missing.

Historical `DAY` and `WEEK_NO` are dataset indices, and imported monetary columns have no currency metadata. Continue to label historical charts and money as imported data/source units. Never map `SDMS_STORES.STORE_ID` to `SDMS_SHOPS.SHOP_ID` without a verified mapping source.

## B. Existing dashboard and data mapping

Frontend entry and dashboard rendering are in `frontend/src/App.jsx` (data loading around lines 84-150; topbar and notifications around 231-252; dashboard and analytics rendering around 390-430). API helper functions are in `frontend/src/api.js`. Express SQL and role filters are in `backend/src/index.cjs`; `backend/src/roleAccess.cjs` declares cashier resources.

| Role / section | Current UI and endpoint | Current Oracle source / query | Current state and gap |
|---|---|---|---|
| Central Admin: shops/users | Dashboard cards; `GET /api/admin/dashboard`; shop/user pages use `GET /api/admin/shops`, `GET /api/users` | `SDMS_SHOPS`; `SDMS_USERS` joined with `SDMS_ROLES` | Real system-wide Oracle values. Live values above. |
| Central Admin: imported products/categories | Dashboard card; `GET /api/admin/products`, `GET /api/admin/categories` | `SDMS_PRODUCTS`; aggregation/grouping over `DEPARTMENT`, `COMMODITY_DESC`, `SUB_COMMODITY_DESC`, `BRAND` | Real historical catalogue/classification. It has no operational price, stock, or sellable status. Keep read-only. |
| Central Admin: historical basket totals and chart | Dashboard, Analytics, Historical baskets page; `GET /api/admin/dashboard`, `GET /api/admin/historical-sales` | `SDMS_BASKETS` joined to `SDMS_BASKET_LINES`; weekly chart groups by `WEEK_NO`; recent rows grouped by basket; top products aggregate `SDMS_BASKET_LINES` joined to `SDMS_PRODUCTS` | Real imported Dunnhumby analytics, separated and labeled as historical. Currency remains unknown. Do not describe as operational SDMS revenue. |
| Central Admin: customer / membership cards and pages | Dashboard and CRUD pages; `GET/POST/PUT/DELETE /api/admin/customers`; matching `/memberships` endpoints | Intended `SDMS_CUSTOMERS`, `SDMS_MEMBERSHIPS` | Both tables absent. API returns schema-not-ready. UI says unavailable; it cannot provide real values yet. |
| Central Admin: operational catalogue | Product page and POS source; `/api/admin/catalog-products` reads/writes | Intended `SDMS_PRODUCT_CATALOG`, linked to `SDMS_SHOPS` and optionally descriptive imported `SDMS_PRODUCTS` | Table absent. Imported products are shown separately and are not sellable. Existing write contract accepts optional price/stock; it must be reconciled to mandatory valid unit price and explicit stock-tracking semantics before enablement. |
| Central Admin: discount rules | Discount page; `/api/admin/discount-rules` and `/api/admin/discount-rule-sets` | Intended versioned rule sets, rules and exclusions | Tables absent. Current API write routes perform rule-row DML in Express and do not call the designed serialized PL/SQL publication package. They must be retired/refactored before enabling the proposed policy. |
| Central Admin: operational sales/revenue/discounts | Sales, dashboard and reports; `/api/admin/sales`, `/api/admin/dashboard`, `/api/reports` | Intended `SDMS_SALES`, `SDMS_SALE_DETAILS` | Tables absent. There are no real new SDMS POS transactions to aggregate. `/api/reports` returns schema-not-ready for operational sales instead of presenting historical rows as current sales. |
| Shop Manager: shop/sales chart and cards | `GET /api/dashboard` | Shop ID is taken from authenticated `req.user`; intended aggregates query `SDMS_SALES` filtered by `SHOP_ID`, `SDMS_PRODUCT_CATALOG` by `SHOP_ID`, `SDMS_MEMBERSHIPS` by `SHOP_ID`, customer joins through sales | Shop assignment/name is loaded from Oracle identity; operational tables are absent, so sales, products, customers and memberships show unavailable, not a real empty count. No cross-shop mapping to imported history is made. |
| Shop Manager: shop pages | `GET /api/shop/resources/:resource`; customer, membership, catalogue, rule and sale SQL binds authenticated `SHOP_ID`; paged results cap at 100 | Intended operational tables; categories read imported `SDMS_PRODUCTS` | Shop filter is server-derived. Operational tables absent. Read APIs need updated constraints and rule-set shapes after migration. |
| Cashier: dashboard and sales | `GET /api/dashboard`; sales bind authenticated `SHOP_ID` and `CASHIER_USER_ID`; resource access is limited by `backend/src/roleAccess.cjs` to customers, catalogue products and sales | Intended sales/catalogue/customer tables | Auth scope is designed shop + cashier. Tables absent. Dashboard cannot report actual cashier statistics. Membership resource is not currently permitted/loaded for cashier; the POS UI therefore lacks live membership display even though server sale calculation attempts to look it up. Add a narrowly authorized membership lookup before claiming membership lookup is available. |
| Cashier: POS sale | `POST /api/shop/sales`; `frontend/src/SalesPOS.jsx` calls through `frontend/src/api.js` | Current Express route validates products/customers and directly manipulates intended catalogue/sales/rule tables | Tables absent, so this cannot currently complete against Oracle. It must become a thin wrapper around the single `PKG_SDMS_SALES.PROCESS_SALE` transaction before operational sales are enabled. |
| Reports | `GET /api/reports` for roles; pagination and role filters in Express | Operational sales/details, customers, memberships, shops/users | Requires absent operational tables. Cashier report type allowlist is limited to sales/payments and filters by cashier ID; manager requested shop is overridden with authenticated shop name. Prefer ID-based filter in final implementation. |
| Chatbot business data | Authenticated `/api/chatbot/message` and alias `/api/chatbot/query` | Reads live metadata and approved actual tables; SQL validator excludes unavailable table and enforces role scope | Oracle-grounded design already exists. It cannot answer from absent operational tables; retain current role-safe behavior and UI. |
| Notification bell/history | `frontend/src/App.jsx` topbar line 232 | No endpoint or table. Bell dot is based on a local preference; clicking it displays the hardcoded “You are all caught up.” | Not an Oracle notification center and currently misleading. No unread count/history/read status is persisted. |
| Application settings | `frontend/src/App.jsx` localStorage key `sdms-settings`; profile endpoints `/api/auth/profile`, `/api/auth/change-password` | Profile data uses `SDMS_USERS`; interface preferences remain local | Keep device-level theme/layout preferences local. Shared operational values such as currency/discount lock belong in Oracle system settings. Do not treat local `currency: RWF` preference as proof of a persisted transaction currency. |
| Operation result messages/errors | Existing Express mutation responses and bottom-right React toast | Some APIs return generic success text after driver success; Oracle `rowsAffected` is not consistently included; backend errors are generally console-only/generic HTTP responses | No persistent Oracle operation message/error center or common operation response. Replace misleading generic toast only when actual driver outcome is available. Never log SQL bind values or secrets. |

### Representative SQL contracts already in the API

Historical card query is shown exactly above. Other relevant current query shapes:

```sql
-- Shops and users by status: GET /api/admin/dashboard
SELECT COUNT(*) TOTAL,
       SUM(CASE WHEN STATUS='ACTIVE' THEN 1 ELSE 0 END) ACTIVE,
       SUM(CASE WHEN STATUS='INACTIVE' THEN 1 ELSE 0 END) INACTIVE
FROM SDMS_SHOPS;

SELECT COUNT(*) TOTAL,
       SUM(CASE WHEN STATUS='ACTIVE' THEN 1 ELSE 0 END) ACTIVE
FROM SDMS_USERS;

-- Historical weekly line value: GET /api/admin/dashboard
SELECT B.WEEK_NO, NVL(SUM(L.SALES_VALUE),0) REVENUE
FROM SDMS_BASKETS B JOIN SDMS_BASKET_LINES L ON L.BASKET_ID=B.BASKET_ID
GROUP BY B.WEEK_NO ORDER BY B.WEEK_NO;

-- Shop operational trend: GET /api/dashboard (currently fails to have a source table)
SELECT TO_CHAR(SALE_DATE,'YYYY-MM-DD') DAY, SUM(TOTAL_AMOUNT) REVENUE
FROM SDMS_SALES
WHERE SHOP_ID=:authenticatedShopId
  AND STATUS='COMPLETED'
  AND SALE_DATE>=TRUNC(SYSDATE)-6
  AND (:cashierId IS NULL OR CASHIER_USER_ID=:cashierId)
GROUP BY TO_CHAR(SALE_DATE,'YYYY-MM-DD') ORDER BY DAY;
```

Never replace unavailable operational queries with `NVL(...,0)` unless the table exists and the SQL completed successfully. A successful aggregate over an existing table can legitimately return zero; missing objects and Oracle errors must remain explicit errors/unavailable states.

## C. Missing implementation and schema

1. Current migration proposal creates ten operational tables; none exist in live Oracle. It reuses imported `SDMS_PRODUCTS` as a descriptive source only, and existing `SDMS_USERS`, `SDMS_ROLES`, and `SDMS_SHOPS` as identity/scope tables.
2. Add a reviewed notification design before any migration: `SDMS_NOTIFICATIONS` for immutable event content/severity/source/actor/shop and `SDMS_NOTIFICATION_RECIPIENTS` for authorized user delivery, per-user read status and resolution. A single global `READ_AT` on the event row is incorrect where multiple users can read the same event. Add notification foreign keys/indexes and safe type/severity/scope checks. Do not create until approval.
3. `SDMS_AUDIT_LOG` records trusted operational events; notifications are user-visible messages. They are distinct concerns. Keep audit rows in successful business transactions. Do not add triggers to imported/history/staging tables.
4. There are no notification routes, durable operation-result routes, centralized error persistence, or role-scoped notification read markers. There is no persistent shared settings API. There are no operation audit writes in the current endpoints.
5. The live API schema account has 237 direct system privileges, including cross-schema data and DDL/user-management capabilities. A runtime privilege-reduction plan is a security prerequisite before treating database packages as an enforcement boundary.
6. `docs/ORACLE_INTEGRATION_AUDIT.md:44` is stale: it says one shop-manager database user exists and no Central Admin account is present. Live Oracle now has three active accounts across all three roles and four active shops. Refresh this assertion and any linked one-account/one-shop assumptions.
7. The rule design in `docs/PLSQL_OPERATIONAL_DESIGN.md` still describes a ten-table migration and sale package; it does not yet include notification delivery/read receipts. Update the design and migration proposal only after this review is approved.

## D. Proposed implementation and migration (not executed)

### Existing objects to reuse

- `SDMS_USERS`, `SDMS_ROLES`, `SDMS_SHOPS`: trusted identity, role and shop references.
- `SDMS_PRODUCTS`: imported product description/category lookup only; snapshot product descriptions into new operational catalogue and receipts. Do not change these rows.
- `SDMS_BASKETS`, `SDMS_BASKET_LINES`, `SDMS_STORES`, campaign/coupon tables: read-only historical analytics, clearly separate and source-currency neutral.
- Existing four sequences remain untouched. Proposed new sequence names are `SEQ_SDMS_CUSTOMERS`, `SEQ_SDMS_MEMBERSHIPS`, `SEQ_SDMS_PRODUCT_CATALOG`, `SEQ_SDMS_DISCOUNT_RULE_SETS`, `SEQ_SDMS_DISCOUNT_RULES`, `SEQ_SDMS_SALES`, `SEQ_SDMS_SALE_DETAILS`, `SEQ_SDMS_AUDIT_LOG`; all were absent in this inventory.

### Minimum proposed new tables

The existing reviewed script `docs/central_admin_operational_schema.sql` proposes ten additive operational tables: `SDMS_CUSTOMERS`, `SDMS_MEMBERSHIPS`, `SDMS_PRODUCT_CATALOG`, `SDMS_DISCOUNT_RULE_SETS`, `SDMS_DISCOUNT_RULES`, `SDMS_DISCOUNT_RULE_EXCLUSIONS`, `SDMS_SALES`, `SDMS_SALE_DETAILS`, `SDMS_AUDIT_LOG`, and `SDMS_SYSTEM_SETTINGS`. Preserve its constraints/policies subject to final DBA review.

For the stated Oracle-based notification requirements, add two proposed tables, making twelve proposed additions total:

- `SDMS_NOTIFICATIONS`: generated message ID, type, severity, title, safe message, source module, event actor, optional shop/entity, operation status/code, created/resolved timestamps and safe resolution metadata. No raw SQL, bind values, passwords, hashes, tokens, connection strings or unnecessary customer PII.
- `SDMS_NOTIFICATION_RECIPIENTS`: `(NOTIFICATION_ID, USER_ID)` primary key, `READ_AT`, and recipient resolution fields; FKs to notification and user, plus indexes for recipient/unread chronology and notification lookup. Backend creates recipient rows only for currently authorized system/role/user/shop audience members. Shop delivery is scoped by the event's shop ID and recipients' assigned shop; Central Admin may receive system-wide notifications.

Any new DDL is additive only. Do not touch historical/staging tables, existing objects, current roles, users, passwords, shop assignments or historical amounts. Extend the existing preflight/recovery/postflight with the two notification tables, constraints/indexes and their objects before migration approval.

### API proposal

Reuse existing Express middleware/JWT identity; never accept role/shop scope from the UI.

- Keep `GET /api/admin/dashboard` system-wide for `CENTRAL_ADMIN`; keep `GET /api/dashboard` for assigned `SHOP_MANAGER`/`CASHIER`.
- Keep current resource and report paths but update SQL for the finalized operational schema and currency/provenance; bind manager/cashier scopes with IDs from `req.user`. Add an authorized cashier membership lookup that returns only the minimum membership result needed by POS.
- Refactor `POST /api/shop/sales` to call only `PKG_SDMS_SALES.PROCESS_SALE`; Express owns commit/rollback. Never write sales/discounts/stock in two places.
- Add `GET /api/notifications?scope=unread|history&page=&pageSize=`, `GET /api/notifications/unread-count`, and `PATCH /api/notifications/:id/read`. Check recipient membership in SQL; Central Admin system-wide, Shop Manager assigned shop, Cashier only own/assigned shop notifications. Do not add unrestricted notification writes from React.
- Normalize successful mutation responses as an actual result, e.g. `{ operation: { status, affectedRows, message, oracleCode } }`, using driver `rowsAffected` after commit. `0` affected means no rows updated/deleted, not success. Never send success before commit.
- Add an audit/notification service after success, using safe backend-derived actor/role/shop/entity metadata. Important error audit may be attempted on a second connection after transaction rollback, with sanitized Oracle error code/message and no binds. If Oracle is unavailable, the UI must say Oracle could not persist that message; do not claim durable notification storage. Persistent failure reporting during a database outage cannot be guaranteed by Oracle alone; any durable out-of-band queue would be a separately approved architecture change.
- Preserve `POST /api/chatbot/message` and `/api/chatbot/query`. Chatbot unavailability must be surfaced but never log prompts, tokens or query binds to notification text.

### Frontend/API files needed after approval

- `backend/src/index.cjs`: centralized notification/read endpoints, audit/operation outcome service, route-specific result metadata, dashboard data refresh contracts, sanitized central error mapping.
- `backend/src/roleAccess.cjs`: precise notification and membership lookup authorization.
- `frontend/src/api.js`: dashboard refresh/notification API clients, pagination and mark-read calls.
- `frontend/src/App.jsx`: load Oracle notification history/count at login and after mutations/page focus; show a top-of-screen role-scoped alert and history while preserving current shell; remove hardcoded “all caught up” and static bell indicator; refresh affected dashboard/resources only after committed operations; retain device preferences only.
- `frontend/src/styles.css`: minimal top notification/error/success/warning presentation using existing palette and responsive behavior. No redesign.
- `frontend/src/SalesPOS.jsx`: live cashier membership lookup/display and refresh/error states; preserve sale UI and receipt design.
- `tests/*`: backend role/shop isolation, recipient read isolation, actual rowsAffected/status semantics, no secret logging, DB unavailable/empty states, rollback/audit behavior, duplicate transaction and sale rule cases. Use isolated/rollback test infrastructure only; never fabricate production rows.
- `docs/central_admin_operational_schema.sql`, `docs/PLSQL_OPERATIONAL_DESIGN.md`, `docs/OPERATIONAL_MIGRATION_RECOVERY.md`, `docs/INTEGRATION_CHECKLIST.md`: include notification schema, grants, preflight/recovery/postflight and implementation tasks before any DDL approval.

## E. Risks and preservation plan

- Keep historical and operational transactions separate. The existing historical chart is real Oracle data, but it is not new SDMS sales and has no confirmed currency. Keep source-unit labels.
- Do not show operational `0` values until the source table exists and the query succeeds; use an explicit unavailable/schema-not-ready state now. After schema exists, a successful zero count is a valid empty state.
- Manager and cashier queries must always constrain `SHOP_ID` from the authenticated database user. Cashier sale queries must also constrain `CASHIER_USER_ID`; frontend role menus are not security enforcement.
- Sales must remain one transaction across header, lines, discount provenance, stock, audit and committed notification/result handling. Check that no notification/audit failure can produce a false sale failure after an already committed sale without an idempotent retry outcome.
- There is no Oracle-only method to durably store a notification while Oracle is down. Show a clear non-persistent connection/error message in that case.
- Existing UI assets, CSS, animations, navigation, login, JWT/bcrypt authentication, chatbot, reports and historical rows remain unchanged in this phase.

### Full existing Express route inventory

- Authentication/account: `POST /api/auth/login`, `GET /api/auth/me`, `POST /api/auth/logout`, `PUT /api/auth/profile`, `POST /api/auth/change-password`; Central Admin user management `GET/POST /api/users`, `PUT/DELETE /api/users/:userId`.
- Dashboards: Central Admin `GET /api/admin/dashboard`; assigned shop roles `GET /api/dashboard`.
- Shop resources and POS: `GET /api/shop/resources/:resource`; `POST /api/shop/sales`.
- Shop administration: `GET/POST /api/admin/shops`, `PUT/DELETE /api/admin/shops/:shopId`.
- Imported data: `GET /api/admin/products`, `/api/admin/categories`, `/api/admin/historical-sales`, `/api/admin/households`.
- Operational admin reads: `GET /api/admin/customers`, `/memberships`, `/discount-rules`, `/catalog-products`, `/sales` (registered from a route loop in `backend/src/index.cjs`).
- Operational admin mutations: `POST/PUT/DELETE /api/admin/customers[/:id]`, `/memberships[/:id]`, `/discount-rules[/:id]`, `/discount-rule-sets[/:ruleId]`, `/catalog-products[/:id]`.
- Reports/chatbot/health: `GET /api/reports`; `POST /api/chatbot/message` and `/api/chatbot/query`; `GET /api/health`.
- There is no settings API, notification API, audit read API, or Oracle database activity API. DDL/schema changes are not exposed by the current API.

## F. Proposed notification table contract (for review only)

These are proposed columns and constraints, not executed SQL. They add to the existing ten-table operational proposal and need matching named-object preflight, recovery and postflight checks.

### `SDMS_NOTIFICATIONS`

| Column | Suggested definition / rule |
|---|---|
| `NOTIFICATION_ID` | `NUMBER` primary key, default from a new `SEQ_SDMS_NOTIFICATIONS` |
| `NOTIFICATION_TYPE` | `VARCHAR2(16) NOT NULL`; check against `SUCCESS`, `INFO`, `WARNING`, `ERROR`, `DATABASE`, `SECURITY`, `SYSTEM` |
| `SEVERITY` | `VARCHAR2(10) NOT NULL`; check against `SUCCESS`, `INFO`, `WARNING`, `ERROR` |
| `TITLE` | `VARCHAR2(200) NOT NULL` |
| `MESSAGE` | `VARCHAR2(2000) NOT NULL`; sanitized, no credentials, tokens, hashes, raw bind values or unnecessary PII |
| `SOURCE_MODULE` | `VARCHAR2(50) NOT NULL` |
| `ACTOR_USER_ID` | Nullable FK to `SDMS_USERS`; preserve event if an actor is later deactivated |
| `SHOP_ID` | Nullable FK to `SDMS_SHOPS`; null means system scope |
| `ENTITY_NAME`, `ENTITY_ID` | Nullable safe entity/table name and identifier for navigation/audit correlation |
| `OPERATION_STATUS` | Nullable check-constrained status such as `SUCCEEDED` or `FAILED` |
| `ORACLE_ERROR_CODE` | Nullable numeric ORA code only; store a sanitized message, never database/sql/binds |
| `CREATED_AT` | `TIMESTAMP DEFAULT SYSTIMESTAMP NOT NULL` |
| `RESOLUTION_STATUS` | `VARCHAR2(12) DEFAULT 'OPEN' NOT NULL`, check `OPEN` / `RESOLVED` |
| `RESOLVED_AT`, `RESOLVED_BY_USER_ID` | Nullable resolution time and FK to `SDMS_USERS` |

Use PK on `NOTIFICATION_ID`; FKs to existing users/shops; check constraints above; indexes on `(SHOP_ID, CREATED_AT)` and `(CREATED_AT)` for authorized history queries. Do not cascade-delete the event when an account or shop is deactivated.

### `SDMS_NOTIFICATION_RECIPIENTS`

| Column | Suggested definition / rule |
|---|---|
| `NOTIFICATION_ID` | FK to `SDMS_NOTIFICATIONS` |
| `USER_ID` | FK to `SDMS_USERS`; backend-selected authorized recipient |
| `READ_AT` | Nullable timestamp; null means unread for this recipient |
| `ACKNOWLEDGED_AT` | Optional per-recipient acknowledgement timestamp when the event requires acknowledgement |

Use composite PK `(NOTIFICATION_ID, USER_ID)` so unread/read state is per authenticated user. Add an index `(USER_ID, READ_AT, NOTIFICATION_ID)` for unread count/history. Authorization SQL must bind `USER_ID=:authenticatedUserId`; for shop-scoped rows it must also constrain `SHOP_ID=:authenticatedShopId`, where the shop ID comes from the authenticated account. A role-wide system message is delivered to authorized current admin recipients by trusted backend code. Never let the frontend select recipient IDs or mark another user's message read.

Keep notification delivery separate from `SDMS_AUDIT_LOG`: audit is immutable event evidence; notification recipients are user-facing, mutable read/acknowledgement state. Retention/archive policy and max message lengths should be reviewed before migration approval.

## Approval boundary

This review has stopped after inventory, mapping, gap analysis and a proposed additive design. No Oracle DDL/DML, app source, historical data, staging data, account, role, credential, or existing database object has been changed. Approval is needed before changing the migration/design for the notification tables or beginning implementation/schema execution.
