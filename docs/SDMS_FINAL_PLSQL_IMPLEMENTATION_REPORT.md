# SDMS final PL/SQL implementation report

**Status:** additive APP PL/SQL layer deployed and compiled. The production sales package was left untouched; production sale-rule fallback and cancellation limitations remain explicit blockers.

## Database environment and safety

- Oracle Database 21c XE, schema `SMARTDISCOUNT`, service `XEPDB1`.
- Live APP schema inspection found the approved 18 tables, 31 enabled/validated foreign keys, named APP sequences and indexes. Parent shop/user/role objects are the existing `SDMS_SHOPS`, `SDMS_USERS`, and `SDMS_ROLES`.
- The APP production source is [the 2026-12-12 readiness report](SDMS_FINAL_PRODUCTION_READINESS_2026-12-12.md). The 2026-12-11 implementation status and SQL inventory are historical snapshots.
- No table, index, sequence, user, role, shop or existing sale object was dropped or recreated. The migration was not rerun. No persistent DML was committed by PL/SQL tests. Tests used one Oracle transaction and rolled it back; sequence gaps from `NEXTVAL` are expected and were not reset.
- The pre-existing invalid, specification-less `PKG_SDMS_SALES` body was not compiled, dropped or replaced. Oracle continues to report its existing three `USER_ERRORS` rows. There are no compilation errors for the new APP units.

## SQL directory organization

The pre-existing numbered SQL directories `00`–`16` were inspected and retained. They include the earlier SDMS schema proposal, historical Dunnhumby/staging SQL, the APP schema/migration, tests, and the already installed sale package. A current APP-only layer is grouped in `database/sql/17_APP_PLSQL/`; the superseded SDMS-only master installer was copied to `database/sql/99_ARCHIVE/legacy_sdms/` and its old path now fails closed with a pointer to the APP installer.

Current entry points:

- `database/sql/00_README_AND_DOCUMENTATION/01_install_app_plsql.sql` is the short master entry point.
- `database/sql/17_APP_PLSQL/13_install_app_plsql.sql` installs the APP functions, packages and views in dependency order.
- `database/sql/17_APP_PLSQL/12_verify_app_plsql.sql` lists current APP unit status, reports APP compile errors, checks the 31 APP foreign keys, and reports the preserved legacy error separately.
- `database/sql/17_APP_PLSQL/14_test_app_functions.sql` and `15_test_app_operations_rollback.sql` are SQL Developer test scripts. The rollback script must run with autocommit disabled.
- `node scripts/deploy_app_plsql.cjs` performs a live read-only preflight; `node scripts/deploy_app_plsql.cjs --apply` applies the same object files through Oracle Thin and stops at the first compile error.

Use SQL Developer **Run Script (F5)** as `SMARTDISCOUNT` on `XEPDB1`. The APP tables must already exist. Oracle DDL commits each object as it is created; reruns use `CREATE OR REPLACE` on only the named APP helper objects and never touch data tables. Review changed source before rerunning an object replacement.

## Database object inventory

There are 20 valid APP PL/SQL objects in the verified set: 7 functions, 4 packages and bodies (8 package objects), and 5 views. Three of the 20 objects (`APP_FN_COMPLETED_MONTHS` and the specification/body of `APP_PKG_SALES`) were already installed before this task and were not replaced.

### Functions

- `APP_FN_COMPLETED_MONTHS(start_date, as_of_date)`: existing completed-calendar-month calculation with month-end clamping via `ADD_MONTHS`.
- `APP_FN_MEMBERSHIP_DISCOUNT(months)`: returns the approved 0%, 1%, 2%, 3%, or 4% tier; rejects null/negative months.
- `APP_FN_DISCOUNT_AMOUNT(subtotal, percent)` and `APP_FN_FINAL_SALE_TOTAL(subtotal, discount)`: validate inputs and round currency amounts to two decimals.
- `APP_FN_SALE_SUBTOTAL(sale_id)`: sums stored detail line subtotals.
- `APP_FN_PRODUCT_STOCK(product_id, shop_id)`: returns stock only when the product belongs to that shop.
- `APP_FN_MEMBERSHIP_ELIGIBLE(customer_id, shop_id, as_of_date)`: requires an active customer and exactly zero or one active matching membership; raises on overlapping active memberships.

### Packages and procedures

- Existing `APP_PKG_SALES.PROCESS_SALE`: the live POS transaction creates a sale, details, discount application, payment, audit, and sale stock movements; calculates financial values in Oracle; checks active actor/shop/product/customer and membership; and supports idempotency by `CLIENT_TRANSACTION_ID`. `backend/src/appOracleApi.cjs` calls this package. It is left unchanged pending the approval described below.
- `APP_PKG_RULES.GET_MEMBERSHIP_RULE(shop_id, as_of_date, completed_months, ...)`: selects one effective active policy. A complete active shop policy wins; otherwise it uses the entire active global policy. It never merges two rule sets. A missing or ambiguous global policy raises a clear application error. The last 36+ tier supports the live global rule's stored `MAX_MONTHS=999` as an open-ended tier.
- `APP_PKG_MAINTENANCE` procedures: `SAVE_CUSTOMER`, `SAVE_CATEGORY`, `SAVE_PRODUCT`, `SAVE_SUPPLIER`, `SAVE_MEMBERSHIP`, `CREATE_RULE_SET`, `SET_RULE_SET_STATUS`, `SAVE_MEMBERSHIP_RULE`, and `SET_RULE_EXCLUSION`. Procedures re-read active actor roles and assigned shops, validate referenced rows and status/range inputs, log audits, and do not commit. Product stock starts at zero through `SAVE_PRODUCT`; inventory changes must use a movement procedure.
- `APP_PKG_OPERATIONS` procedures: `WRITE_AUDIT`, `RECORD_STOCK_MOVEMENT`, `CREATE_NOTIFICATION`, `PROCESS_LOW_STOCK_NOTIFICATIONS`, `GET_SHOP_SUMMARY`, and `OPEN_SALES_TREND`. Stock changes lock the product row, validate shop scope and nonnegative result, then write the movement and audit together. The low-stock cursor routes notifications to active managers assigned to the product's shop and checks existing product/recipient source keys before insert. Reporting procedures revalidate the active actor and shop scope.

No procedure commits. Node owns the application transaction boundary. Actor role/shop values are re-read from existing Oracle auth tables; no caller-supplied role string is trusted. The SMARTDISCOUNT schema account still has broad direct SQL authority, so these controls govern the supported application packages/API, not a hostile SQL session using that account.

### Views and triggers

- `APP_V_SALES_BY_SHOP`: completed sales, revenue and discounts by existing shop.
- `APP_V_MONTHLY_SALES`: completed operational sales by shop/month.
- `APP_V_LOW_STOCK`: active inventory-tracked products at/below reorder level.
- `APP_V_MEMBERSHIP_DISTRIBUTION`: membership counts by shop/status.
- `APP_V_SALE_RECEIPT`: operational sale, customer, shop and payment receipt fields.

Every view reads APP operational tables (and the preserved shop table where needed); none reads `SDMS_BASKETS` or `SDMS_BASKET_LINES`. Backend role authorization is still required when selecting shop-level rows.

No triggers were installed. The application and packages already own timestamps and audit writes; adding triggers would duplicate audit activity.

## Cursor rationale

`PROCESS_LOW_STOCK_NOTIFICATIONS` uses an explicit cursor because each qualifying product must be routed to each active assigned Shop Manager, checked for an existing notification key, then written with an audit event in the caller's transaction. The ordered cursor handles one shop/product/recipient row at a time. Any Oracle exception escapes and the caller can roll back the entire batch; there is no internal commit.

`OPEN_SALES_TREND` returns a ref cursor for a set-based monthly aggregate after checking actor scope. It does not row-process a report that SQL can aggregate efficiently.

## Backend integration and authorization

- Existing `/api` operational sales already call `APP_PKG_SALES.PROCESS_SALE` and preserve frontend response mapping.
- Existing authentication continues to use `SDMS_USERS` and `SDMS_ROLES`; existing shop references use `SDMS_SHOPS`. `APP_CUSTOMERS` remains the only operational customer table.
- Dashboard/report/API routes continue to query APP data with role/shop filters. The new maintenance and operations packages are compiled and tested but are not yet wired into the existing CRUD HTTP routes, which continue to execute validated bind SQL in `backend/src/appOracleApi.cjs`. Replacing those handlers requires mapping each existing request/response contract to the procedures and regression testing it; no frontend contract was changed here.
- Historical Dunnhumby reporting remains separate and does not feed operational sales totals or RWF values.

## Actual Oracle compilation and tests

On 2026-12-12, `node scripts/deploy_app_plsql.cjs --apply` connected to `SMARTDISCOUNT` / `XEPDB1`, confirmed the exact 18 APP tables and 31 validated APP foreign keys, and compiled 17 newly added APP objects. The combined verified set contains 20 valid APP objects (7 functions, 4 package specs, 4 package bodies, 5 views) and zero `USER_ERRORS` for the new APP units. The only remaining compilation errors are the 3 pre-existing rows on orphan `PKG_SDMS_SALES`.

`node scripts/test_app_plsql.cjs` passed live Oracle function, tier, month-end, financial, active-rule, complete shop-override, whole-set global-fallback, CRUD procedure, rule/exclusion, movement, notification, summary/trend, and manager cross-shop denial checks. All test DML was rolled back. It verified that all APP row counts and tested stock balances returned to their pre-test values.

Additional checks passed:

- `node scripts/test_app_sales_rollback.cjs`: existing sales procedure created one sale and related rows, idempotent retry returned the same sale, stock changes matched, and all changes rolled back.
- `node scripts/test_app_oracle_api_rollback.cjs`: live role/read checks and category/customer/product/stock/membership/rule-set API CRUD transaction rolled back; row counts were unchanged.
- `node scripts/test_app_auth_roles_http.cjs`: Oracle JWT role reload, cross-role denial, legacy endpoint block, and role-scoped Oracle chatbot passed; no database writes.
- `node scripts/verify_app_migration.cjs`: read-only check passed with migration run 1 `COMPLETED`, expected approved source hash, 2,758 unique mappings, all imported sale relationships and duplicate receipts verified, and all 31 foreign keys validated.
- `node --test tests/*.test.cjs`: 33 passed, 0 failed.

Live counts after the rollback tests remain: `APP_SALES` 326 (323 imported plus 3 live sales), `APP_CUSTOMERS` 240, `APP_PRODUCTS` 240, `APP_STOCK_MOVEMENTS` 3, `APP_NOTIFICATIONS` 0, `APP_AUDIT_LOG` 327, `APP_MIGRATION_RUNS` 1 and `APP_MIGRATION_ID_MAP` 2,758. No migration, committed sale, or persistent test row was created by this PL/SQL task.

## Outstanding issues and approval gate

1. `APP_PKG_SALES` currently raises an error when an active shop-specific set is incomplete, rather than using the complete global set as a whole. The new resolver implements the requested rule, but production sales will continue using the old resolver until the existing package body is replaced. Its current last tier also has `MAX_MONTHS=999`; the new resolver treats the final tier as 36+ while the existing sale body does not resolve months above that cap. Replacing the live package body is necessary to make checkout use the new policy. The user explicitly required separate approval before replacing a live object; no replacement was run.
2. The current APP schema has no refund ledger, refund status, or external-payment refund workflow. A safe sale-cancellation procedure cannot mark an already-completed payment as cancelled or restore stock without a refund policy/confirmation contract. No cancellation procedure or live sale-state change was made.
3. The new maintenance/operations packages are not yet called by the existing CRUD API routes. Wire them only after mapping current request/response behavior, especially product creation's opening stock movement and customer first/last-name fields. Existing CRUD remains on the tested Oracle bind-SQL paths in the meantime.
4. Views expose aggregates across shops to the schema owner. Do not grant the views directly to end users; continue using authenticated backend role/shop enforcement.

**Approval needed to finish the remaining production integration:** authorize replacing the live `APP_PKG_SALES` body with a reviewed implementation using `APP_PKG_RULES`, then run the rollback/idempotency suite. Separately specify whether cancellations require confirmed external refunds and where refunds must be recorded. Until then, the current checkout remains live and the new PL/SQL helpers are installed without replacing its package.
