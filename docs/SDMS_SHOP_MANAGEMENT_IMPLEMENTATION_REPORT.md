# SDMS Central Admin Shop Management Implementation Report

Date: 12 December 2026

## Oracle inspection

Read-only Oracle metadata inspection was run against `SMARTDISCOUNT` on `XEPDB1`. `SDMS_SHOPS` is the authoritative directory; no shop table or schema change was created.

| Column | Oracle type | Nullability/default |
|---|---|---|
| `SHOP_ID` | `NUMBER` | Required; `IDENTITY_COLUMN=YES`, default `SMARTDISCOUNT.ISEQ$$_76504.NEXTVAL` |
| `SHOP_CODE` | `VARCHAR2(30 BYTE)` | Required |
| `SHOP_NAME` | `VARCHAR2(150 BYTE)` | Required |
| `ADDRESS` | `VARCHAR2(300 BYTE)` | Optional |
| `PHONE` | `VARCHAR2(30 BYTE)` | Optional |
| `STATUS` | `VARCHAR2(10 BYTE)` | Required; default `ACTIVE`; check allows only `ACTIVE` or `INACTIVE` |
| `CREATED_AT` | `TIMESTAMP(6)` | Required; default `CURRENT_TIMESTAMP` |

`PK_SDMS_SHOPS` and `UQ_SDMS_SHOPS_CODE` are enabled/validated. The code is unique; shop name is not constrained as unique. `CK_SDMS_SHOPS_STATUS` is enabled/validated. There is no email column. Inserts omit `SHOP_ID` and let Oracle generate it. No schema DDL or DML was run for this feature.

Oracle reports `NLS_CHARACTERSET=AL32UTF8`. Shop field validation measures UTF-8 byte length because these columns use byte semantics. The live directory count at inspection was **4 total, 4 active, 0 inactive**.

## Foreign keys and deletion protection

The live `ALL_CONSTRAINTS` inspection found six enabled, validated `NO ACTION` foreign keys to the shop key:

- `SDMS_USERS.SHOP_ID`
- `APP_DISCOUNT_RULE_SETS.SHOP_ID`
- `APP_MEMBERSHIPS.SHOP_ID`
- `APP_NOTIFICATIONS.SHOP_ID`
- `APP_PRODUCTS.SHOP_ID`
- `APP_SALES.SHOP_ID`

`APP_STOCK_MOVEMENTS.SHOP_ID` also exists but has no direct FK to `SDMS_SHOPS`; it is explicitly checked in the delete guard. Sale details and payments are protected through their sale relationship. Permanent deletion is offered only after deactivation in the UI and is allowed only when a locked, transactional precheck finds no assigned users, rule sets, memberships, notifications, products, sales, or stock movements. If any exist, API returns HTTP 409 with dependency counts and recommends deactivation. The database's FK constraints remain enabled as a final safeguard; `ORA-02292` is reported as a safe conflict. No dependent records are cascaded or removed.

Deactivation/reactivation updates only `SDMS_SHOPS.STATUS` and writes an `APP_AUDIT_LOG` event in the same transaction. User assignments and history remain unchanged. Login rejects accounts assigned to inactive shops; user-assignment lists use active shops only. Editing an unrelated user field can preserve an existing inactive-shop assignment unchanged, but the API rejects assigning a new user or moving an assignment to an inactive shop. The editor displays the retained inactive assignment explicitly. New product, membership, active discount-set, and sale writes lock/check the target shop is active. User create/update also locks and validates an active shop before assigning it. These row locks serialize new assignments/operations with shop deactivation; existing Oracle sales package checks remain in place.

## API routes

All routes pass through the existing authenticated Oracle API middleware. The server derives actor identity and role from the verified, Oracle-refreshed token; shop writes require `CENTRAL_ADMIN`.

- `GET /api/admin/shops?page=&pageSize=&search=&status=` — Oracle search, status filter, summary counts and pagination.
- `GET /api/admin/shops/:id` — retrieve the current Oracle row for editing.
- `POST /api/admin/shops` — create using identity-generated ID.
- `PATCH /api/admin/shops/:id` — update only submitted, changed fields so a stale form cannot overwrite unchanged columns. `PUT` remains for compatibility with full validated updates.
- `PATCH /api/admin/shops/:id/status` — deactivate/reactivate.
- `DELETE /api/admin/shops/:id` — permanent deletion only when the dependency precheck is clear.

Shop codes are normalized to uppercase, length/character validated and checked case-insensitively before insert/update. Oracle's unique constraint handles concurrent duplicate-code attempts. Name is required and length checked but is not treated as unique because the live schema has no name uniqueness constraint. Phone is optional and checked against a conservative international-format character/length rule; email validation is not applicable because there is no email column. SQL values use binds. Mutations and audit events commit or roll back together. Oracle connection failures return a sanitized HTTP 503; unique/FK conflicts return HTTP 409.

Audit actions use the existing `APP_AUDIT_LOG` and `APP_SEQ_AUDIT`. No new audit table or sequence was created.

## Central Admin interface

The Shops route now renders a dedicated Oracle-backed management page instead of the generic read-only table. It provides:

- Title, description and **Add New Shop** form using only real columns.
- Live total/active/inactive summary cards.
- Search by code, name, address or phone; status filter; paginated Next/Previous and page-size controls.
- Oracle loading state, empty state, error banner and success/error toast.
- Edit form prefilled from the detail endpoint.
- Explicit deactivate/reactivate confirmation that explains history is retained.
- Permanent delete confirmation and action shown for inactive shops only; the API still blocks all dependent records.

Successful changes reload the Oracle directory, dashboard count and active-shop references used by user assignment forms and filters. No shop records are read from `localStorage`, prototype state or mock responses.

## Tests and verification

- `node --check backend/src/appOracleApi.cjs` — passed.
- `npm.cmd run build` — passed; Vite reports the existing large JavaScript chunk warning.
- `node --test tests/*.test.cjs` — passed, 45 tests total. The new shop handler tests use a fake Oracle connection to cover list/filter/page/summary, Central Admin-only access, required and invalid fields, identity insert, duplicate code, update, deactivate/reactivate, deletion blocked by dependent sales, deletion allowed when empty, active-shop assignment validation, and sanitized Oracle outage response. These tests do not write to Oracle.
- `node scripts/test_app_auth_roles_http.cjs` — passed read-only against configured Oracle. Admin shop list returned 4/4 rows; shop detail succeeded; Shop Manager and Cashier list requests returned 403. Existing role and fixed chatbot scope checks also passed. The tool reported `databaseWrites: false`.
- Oracle metadata/status/count checks were read-only. The live `SMARTDISCOUNT.SDMS_SHOPS` count remained 4 total / 4 active / 0 inactive during inspection.

No Oracle write test, shop creation, status change, deletion, or test-record insertion was run against the configured database. This workspace is connected to the existing operational database and no isolated restored test database was configured. Therefore live Oracle CRUD behavior is implemented but still needs an isolated restored-database integration run before final production acceptance.

## Remaining limitations / next steps

- No Oracle DDL was required or executed.
- Validate this module against an isolated restored Oracle database using dedicated test shops and a rollback-tested harness. Confirm identity insert/returning behavior, audit writes, FK blocking, and complete rollback there.
- After that isolated test, deploy the API to the approved central HTTPS server and repeat role tests through HTTPS. Do not execute shop write tests against production without separate scoped authorization.
- The schema has no email field and does not enforce unique shop names; the UI does not invent either behavior.
