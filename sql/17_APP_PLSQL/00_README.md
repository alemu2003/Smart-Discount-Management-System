# APP Oracle PL/SQL layer

This directory contains the current APP-only PL/SQL extension for Oracle 21c XE, schema `SMARTDISCOUNT`, service `XEPDB1`. It assumes the approved 18 `APP_*` tables, their 31 validated foreign keys and sequences already exist. It never recreates those objects. The existing `SDMS_SHOPS`, `SDMS_USERS`, and `SDMS_ROLES` remain the shop and authentication sources.

## Deployment order

1. Confirm the connection is `SMARTDISCOUNT` / `XEPDB1` and run `node scripts/deploy_app_plsql.cjs` for read-only preflight.
2. Run `13_install_app_plsql.sql` in SQL Developer with **Run Script (F5)**, or run `node scripts/deploy_app_plsql.cjs --apply`. Both paths create or replace only the APP helper functions, new APP packages and APP views listed in this directory. Oracle DDL auto-commits each object.
3. Run `12_verify_app_plsql.sql`, then `14_test_app_functions.sql` and `15_test_app_operations_rollback.sql`. The last script uses a savepoint and rolls back. It must not be run with autocommit enabled.
4. Existing sale integration remains through `APP_PKG_SALES.PROCESS_SALE`; use `node scripts/test_app_sales_rollback.cjs` for the sale idempotency/rollback check.

## Object map

- `APP_FN_COMPLETED_MONTHS` is the already-installed calendar-month function and is deliberately not replaced here. Its month-end calculation clamps with Oracle `ADD_MONTHS`.
- `APP_FN_MEMBERSHIP_DISCOUNT` implements the approved 0–5/6–11/12–23/24–35/36+ month tiers. `APP_PKG_RULES.GET_MEMBERSHIP_RULE` resolves only effective active policies. A complete active shop override wins; if absent or incomplete, the entire active global default is used. It never combines rules from two sets and raises on missing/ambiguous global policy.
- `APP_FN_DISCOUNT_AMOUNT`, `APP_FN_FINAL_SALE_TOTAL`, `APP_FN_SALE_SUBTOTAL`, `APP_FN_PRODUCT_STOCK`, and `APP_FN_MEMBERSHIP_ELIGIBLE` centralize financial, stock and membership checks.
- Existing `APP_PKG_SALES.PROCESS_SALE` is the live transactional POS procedure. It calculates discounts, persists sale details/payment/audit, applies stock movements and supports idempotent retries. The backend calls it from `backend/src/appOracleApi.cjs`.
- `APP_PKG_MAINTENANCE` provides role-checked customer, category, product, supplier and membership save procedures plus rule/rule-set/exclusion maintenance. It does not commit. Product stock changes must use a movement; new products start at zero stock.
- `APP_PKG_OPERATIONS` provides audit writes, stock movements, low-stock notifications and shop-scoped dashboard/trend procedures. Its notification processor uses an explicit cursor over active low-stock products and assigned active managers. It is idempotent for each manager/product source key. Procedures do not commit.
- `APP_V_SALES_BY_SHOP`, `APP_V_MONTHLY_SALES`, `APP_V_LOW_STOCK`, `APP_V_MEMBERSHIP_DISTRIBUTION`, and `APP_V_SALE_RECEIPT` report APP operational data only. They do not read the historical basket tables. Backend authorization remains required for shop scope.
- No trigger is installed: API/package code already writes timestamps and audit events. Triggers would risk duplicate audit rows and are not needed for current workflows.

## Cursor use

`APP_PKG_OPERATIONS.PROCESS_LOW_STOCK_NOTIFICATIONS` uses an explicit cursor because each low-stock product must be routed to each active manager assigned to that shop, checked for an existing idempotent notification, then inserted together with its audit event. The cursor query is ordered by shop, product and manager. Oracle exceptions abort the caller's transaction; the package never commits partial work.

The report cursor in `OPEN_SALES_TREND` returns grouped completed operational sales by calendar month after checking the authenticated actor's role and shop assignment. Set-based aggregation is used for the report itself.

## Security and transactions

Pass the actor's Oracle `USER_ID` from the authenticated backend. Packages re-read active role and assigned shop from `SDMS_USERS` joined to `SDMS_ROLES`; caller-provided role codes are never accepted. Central Admin can select an active shop; Shop Manager is constrained to their assigned active shop. Customer/category/supplier master changes and global rule-set changes require Central Admin. Reusable routines never commit. The Node API owns the transaction boundary.

The schema account has direct object privileges, so these checks protect the supported application path, not a hostile principal with unrestricted SQL access as `SMARTDISCOUNT`. Do not grant these objects directly to end users.

## Legacy SQL directories

The numbered SQL directories `00`–`16` are retained because they contain the historical Dunnhumby/staging design, earlier SDMS proposals, migration source/verification, and the existing APP schema and sale package. The old SDMS-only installer under `14_DEPLOYMENT_AND_ROLLBACK` is not the current application deployment master. For the live APP layer, start here and do not run old scripts that create `SDMS_*` operational tables or compile the preserved orphan `PKG_SDMS_SALES` body.

`APP_PKG_SALES` is already installed and valid. Its live source is not replaced by this deployment. A reviewed alternative body is required before correcting its shop-override fallback edge case; see the final implementation report and approval blocker.
