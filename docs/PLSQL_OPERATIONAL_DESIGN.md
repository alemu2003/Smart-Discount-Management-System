# SDMS operational PL/SQL design (final proposal for review)

This document defines the contracts and dependencies for code to be written only after approval of `central_admin_operational_schema.sql`. It contains design, not executable PL/SQL. Oracle DDL/package execution has not occurred. Node.js remains responsible for bcrypt password hashing, JWT issuance/validation, and request authentication.

## Final operational table set

The migration defines ten new tables:

1. `SDMS_CUSTOMERS` — operational customer identities. Imported household keys are not customers and have no relationship to this table.
2. `SDMS_MEMBERSHIPS` — membership periods per customer and shop.
3. `SDMS_PRODUCT_CATALOG` — shop-specific descriptions, mandatory selling price, inventory tracking mode and stock.
4. `SDMS_DISCOUNT_RULE_SETS` — versioned, dated scope for one global or shop-specific discount type.
5. `SDMS_DISCOUNT_RULES` — tiers/rates within a rule set.
6. `SDMS_DISCOUNT_RULE_EXCLUSIONS` — catalog products excluded from one specific rule.
7. `SDMS_SALES` — new operational receipts only, with currency, idempotency reference, totals, cashier/shop/customer, and discount provenance.
8. `SDMS_SALE_DETAILS` — immutable product/price/quantity/discount snapshots for each receipt line.
9. `SDMS_AUDIT_LOG` — append-only audit events for operational records.
10. `SDMS_SYSTEM_SETTINGS` — shared settings including the operational currency and global discount serialization row.

Existing tables reused without DDL changes: `SDMS_USERS`, `SDMS_ROLES`, `SDMS_SHOPS`, and `SDMS_PRODUCTS`. Historical tables (`SDMS_BASKETS`, `SDMS_BASKET_LINES`, imported `SDMS_PRODUCTS` descriptions, campaigns, coupons, and staging tables) remain separate and unmodified. No historical store-to-shop mapping is introduced.

## Relationships, keys, constraints and indexes

- Memberships reference one customer and one shop; unique `(CUSTOMER_ID, SHOP_ID, START_DATE)` prevents duplicate period starts. Date/status checks and customer/shop indexes support active lookup and history.
- Each catalogue row references one shop and optionally one `SDMS_PRODUCTS.PRODUCT_ID`. `UNIT_PRICE` is `NOT NULL` and strictly positive. `TRACK_INVENTORY='Y'` requires a non-null, nonnegative stock balance; `'N'` requires null stock. Shop-scoped SKU/source uniqueness and name/classification indexes support lookup. An active catalogue row is sellable only when it belongs to the sale's shop and has a valid price; no imported product alone is sellable.
- A rule set belongs to either the global scope (`SHOP_ID IS NULL`) or one shop, has one type (`MEMBERSHIP` or `SALE`), a date interval, and draft/active/inactive status. Child rules reference `(RULE_SET_ID, RULE_TYPE)`. Rule sequence is unique per set; tier values and percentage checks restrict the row shape and rate to 0–100.
- Membership rule sets must contain exactly the five approved rows in sequence: 0–5 months/0%, 6–11/1%, 12–23/2%, 24–35/3%, 36–999/4%. Sale rule sets contain exactly one rate row. The package validates exact membership ranges/rates and complete set shape before activation.
- `SDMS_DISCOUNT_RULE_EXCLUSIONS` has composite PK `(RULE_ID, CATALOG_PRODUCT_ID)` and FKs to a rule and a catalogue row. This prevents duplicate exclusions. The package also validates that a shop-specific set only excludes catalogue products belonging to its shop. Global sets may exclude catalog IDs across shops.
- Sales have unique receipt number and unique `(SHOP_ID, CLIENT_TRANSACTION_ID)`, FKs to shop/customer/cashier, and composite FK provenance tying the applied rule to its set. Amount checks require nonnegative totals and `TOTAL_AMOUNT = SUBTOTAL - DISCOUNT_AMOUNT`; payment/status/currency checks constrain values. `REQUEST_HASH` binds the idempotency key to canonical request contents.
- Sale details reference the sale, catalogue row and optional applied rule; quantity/price/discount/net line checks apply. Header/line indexes support shop/date, cashier/date, customer/date, sale lookup and product performance.
- Audit rows reference actor user with `ON DELETE SET NULL`, and have event/actor/target indexes. Settings use key as PK and reference the updater user. The migration initializes `OPERATIONAL_CURRENCY_CODE=RWF` and `DISCOUNT_GLOBAL_LOCK=1` for new operations only.

## Product and inventory policy

`SDMS_PRODUCT_CATALOG.UNIT_PRICE` is mandatory on every row and nonnegative. POS additionally requires `STATUS='ACTIVE'`, the authenticated shop ID, an existing catalogue ID, and a valid price from the database. `SDMS_PRODUCTS` is a descriptive imported source only; the operational catalogue stores a snapshot of its description so later catalogue edits do not alter imported product records or saved receipt descriptions.

Inventory is explicit per catalogue row. Tracked rows use `TRACK_INVENTORY='Y'` and must have a numeric stock balance, including zero. POS locks these rows and rejects quantities above available stock; successful sale processing decrements stock in the same transaction. Untracked rows use `TRACK_INVENTORY='N'` and `STOCK_QUANTITY IS NULL`; POS neither checks nor decrements stock for them. The package rejects malformed combinations even if data entered outside the UI.

## Discount validation and concurrency contract

1. Rule sets use inclusive effective dates. A null start/end means unbounded. `EFFECTIVE_TO` must not precede `EFFECTIVE_FROM`.
2. At most one active set of a given type may cover any date for a given scope. Effective dates are normalized to calendar days and inclusive. Intervals overlap if `new_from <= old_to AND old_from <= new_to`, treating null bounds as unbounded. A published set cannot be edited in place; publish a replacement version, then deactivate the old set atomically.
3. Membership sets are complete, exact approved five-tier sets with no gaps, overlaps, missing tiers, duplicate sequence, or altered percentages. The migration seeds one active, unbounded global default set with the five approved tiers. Shop-specific membership sets fully replace the global set for that shop and period; they do not inherit individual tiers. If there is no matching shop override, use the matching global set.
4. SALE sets contain exactly one SALE rate row. Both types are limited to 0–100%. Exclusions reference catalogue entries and are validated against the rule-set scope.
5. Every rule publication operation, global or shop-specific, first locks the same seeded `SDMS_SYSTEM_SETTINGS` row `DISCOUNT_GLOBAL_LOCK FOR UPDATE`; shop-specific operations then lock their `SDMS_SHOPS` row. Multi-shop operations lock shops in ascending ID order. This shared mutex serializes global and shop publication against one another. While holding it, validate and prohibit inclusive date overlaps for the same `(RULE_TYPE, scope)`; global and shop-specific sets may overlap by design because a complete shop override takes precedence over the global default during its active window. That cross-scope precedence is deterministic, not a duplicate-set conflict. Activate/deactivate the complete set in one transaction; the Express caller commits only after the package returns successfully.
6. Rule writes from the application must use this package. For the database to enforce the no-bypass boundary, the production Node runtime principal must have package `EXECUTE` and required read privileges, but no direct DML on rule tables. The current schema-owner connection model must be replaced or restricted before claiming this boundary against arbitrary SQL clients.

### Sale discount selection

Discounts do not stack. A matching active SALE rule set has precedence if it has at least one non-excluded line. Its rate is applied to eligible line amounts only; excluded lines receive no discount. If there is no eligible SALE rule, an active member's effective MEMBERSHIP rule is applied to eligible lines, excluding that rule's excluded products. If an active member has no valid effective shop override or global membership set, reject the sale with a clear rule-configuration error; never silently grant zero or consult legacy rows. For a non-member with no eligible SALE rule, zero discount is correct. This establishes one selected rule and rule set for receipt provenance and gives exclusions a clear meaning. Rounding is to two decimal places per line; the final line allocation absorbs any rounding remainder so line net totals equal the receipt total exactly.

## Authoritative sale-processing workflow

There is one sale writer: `PKG_SDMS_SALES.PROCESS_SALE`. Express must stop inserting `SDMS_SALES`, inserting `SDMS_SALE_DETAILS`, or decrementing stock itself. `POST /api/shop/sales` remains the authenticated API facade, but invokes the package and commits/rolls back the connection. The POS client sends an opaque `clientTransactionId` (UUID) and the intended items/payment/customer; it never supplies trusted price, discount, currency, shop, or cashier values.

1. Node validates the JWT and role. The package independently reads active user role, assigned active shop, and shop scope from `SDMS_USERS`, `SDMS_ROLES`, and `SDMS_SHOPS`; it permits only `SHOP_MANAGER` or `CASHIER` sale actors and does not trust client shop/cashier IDs.
2. Canonicalize shop-derived actor scope, customer, payment details, and sorted product/quantity pairs; calculate SHA-256 in Node. Package takes `(shop_id, client_transaction_id, request_hash)` and checks existing receipt before new work. If key/hash match, return the existing receipt (idempotent retry); if the key exists with a different hash, return conflict. On a concurrent unique-key collision, roll back to the savepoint, reread the committed receipt, and apply the same hash comparison. Unique `(SHOP_ID, CLIENT_TRANSACTION_ID)` closes concurrent duplicate races.
3. Set a savepoint and lock all unique catalogue rows in stable ID order. Require active same-shop entries, mandatory valid prices, valid positive quantities, and sufficient stock for tracked items. Calculate each rounded line subtotal from locked database prices, then calculate receipt subtotal as the sum of those line subtotals.
4. Read `OPERATIONAL_CURRENCY_CODE` once and persist it to `SDMS_SALES.CURRENCY_CODE`; the package rejects a supplied code that does not match the setting. The migration initializes this setting as `RWF` for new operational transactions. Historical imported amounts have no inferred currency and stay labeled as source values.
5. Read active customer/membership and resolve the rule set under the discount policy above. Compute each line discount, rule/rule-set IDs, rate, membership months if applicable, subtotal, discount, and final total on the server.
6. Insert sale header and all detail snapshots, update tracked stock, and append audit entries in this same transaction. Verify the sum of line net totals equals the header total.
7. Package verifies sum of line subtotals equals header subtotal and sum of line net totals equals header total, then returns receipt and computed amounts without committing. Express commits only after a successful package result; on any error Express rolls back. Package exceptions roll back to its savepoint and re-raise. No partial receipt, line, audit, or stock change may remain.

## PL/SQL object dependency map

| Object | Dependencies | Contract |
|---|---|---|
| `FN_COMPLETED_MONTHS` | `SDMS_MEMBERSHIPS` | Completed calendar months from membership start to the sale date; future starts return zero; month-end semantics must be consistent. |
| `FN_MEMBERSHIP_DISCOUNT` | `SDMS_DISCOUNT_RULE_SETS`, `SDMS_DISCOUNT_RULES`, `SDMS_DISCOUNT_RULE_EXCLUSIONS` | Resolve shop override or global complete tier set and return rate, rule ID and set ID; reject ambiguous/incomplete active sets. |
| `FN_CALCULATE_DISCOUNT` | Rule set/rule/exclusion tables, optional membership | Select the one applicable SALE or MEMBERSHIP rule and eligible line set; no stacking. |
| `FN_CALCULATE_FINAL_TOTAL` | None | Round and enforce nonnegative subtotal/discount and final total. |
| `PKG_SDMS_USERS` | Existing `SDMS_USERS`, `SDMS_ROLES`, `SDMS_SHOPS`; new `SDMS_AUDIT_LOG` | Account metadata/role/shop changes only; no password creation, bcrypt, or login/JWT functions. Audit excludes hashes. |
| `PKG_SDMS_MEMBERSHIP` | `SDMS_CUSTOMERS`, `SDMS_MEMBERSHIPS`, `SDMS_SHOPS`, audit | Customer registration and membership create/renew/status operations. |
| `PKG_SDMS_DISCOUNT` | Rule sets/rules/exclusions, shops, system settings, audit | Locked complete-set publication, replacement, deactivation, scope checks, and effective set lookup. |
| `PKG_SDMS_SALES` | Sales/details/catalog, customers/memberships, rules/exclusions, users/roles/shops, currency setting, audit | Sole transactional sale and stock workflow described above. |
| `PKG_SDMS_REPORTS` | Operational tables plus identity/shop tables | System-wide and authorized shop/cashier reports. Historical reports remain independent queries over imported tables. |

### Planned package procedures

- `PKG_SDMS_USERS`: `CREATE_USER_RECORD`, `UPDATE_USER_RECORD`, `DEACTIVATE_USER_RECORD`, `ASSIGN_USER_ROLE_SHOP`; metadata only, no password or JWT operations.
- `PKG_SDMS_MEMBERSHIP`: `REGISTER_CUSTOMER`, `UPDATE_CUSTOMER`, `REGISTER_MEMBERSHIP`, `RENEW_MEMBERSHIP`, `CHANGE_MEMBERSHIP_STATUS`, `GET_ACTIVE_MEMBERSHIP`.
- `PKG_SDMS_DISCOUNT`: `CREATE_DRAFT_SET`, `REPLACE_DRAFT_RULES`, `SET_RULE_EXCLUSIONS`, `VALIDATE_AND_ACTIVATE_SET`, `DEACTIVATE_SET`, `GET_EFFECTIVE_SET`. All writes lock scope and validate as one transaction.
- `PKG_SDMS_SALES`: `PROCESS_SALE` is the only operational sale writer; returns sale/receipt identity and computed currency/totals/provenance. A separate `VOID_OR_REVERSE_SALE` procedure should be defined with immutable receipt retention before reversals are enabled.
- `PKG_SDMS_REPORTS`: `GET_SALES_SUMMARY`, `GET_SALES_TREND`, `GET_PRODUCT_PERFORMANCE`, `GET_MEMBERSHIP_SUMMARY`, `GET_CUSTOMER_ACTIVITY`. Each shop-scoped call requires an authorized shop ID supplied by Node.

## Exact PL/SQL call contracts

These signatures are the proposed public contract; package bodies remain a later deliverable. They use Oracle built-in scalar types, CLOB JSON inputs, scalar OUT values, and `SYS_REFCURSOR`. Do not expose schema-level object/VARRAY/nested-table arguments to the current Node runtime.

```text
FUNCTION FN_COMPLETED_MONTHS(
  p_start_date IN DATE, p_as_of_date IN DATE
) RETURN PLS_INTEGER;

FUNCTION FN_MEMBERSHIP_DISCOUNT(
  p_shop_id IN NUMBER, p_completed_months IN PLS_INTEGER,
  p_as_of_date IN DATE, p_rule_id OUT NUMBER, p_rule_set_id OUT NUMBER
) RETURN NUMBER;

FUNCTION FN_CALCULATE_DISCOUNT(
  p_shop_id IN NUMBER, p_customer_id IN NUMBER, p_sale_date IN DATE,
  p_items_json IN CLOB, p_discount_type OUT VARCHAR2,
  p_rule_id OUT NUMBER, p_rule_set_id OUT NUMBER,
  p_membership_months OUT PLS_INTEGER
) RETURN NUMBER;

FUNCTION FN_CALCULATE_FINAL_TOTAL(
  p_subtotal IN NUMBER, p_discount_amount IN NUMBER
) RETURN NUMBER;

PKG_SDMS_SALES.PROCESS_SALE(
  p_shop_id IN NUMBER, p_actor_user_id IN NUMBER,
  p_client_transaction_id IN VARCHAR2, p_request_hash IN CHAR,
  p_customer_id IN NUMBER, p_payment_method IN VARCHAR2,
  p_amount_received IN NUMBER, p_items_json IN CLOB,
  p_sale_id OUT NUMBER, p_receipt_number OUT VARCHAR2,
  p_subtotal OUT NUMBER, p_discount_amount OUT NUMBER,
  p_total_amount OUT NUMBER, p_change_amount OUT NUMBER,
  p_currency_code OUT CHAR, p_discount_type OUT VARCHAR2,
  p_discount_percent OUT NUMBER, p_rule_id OUT NUMBER,
  p_rule_set_id OUT NUMBER, p_membership_months OUT PLS_INTEGER
);

PKG_SDMS_DISCOUNT.REPLACE_SET(
  p_rule_set_id IN OUT NUMBER, p_rule_type IN VARCHAR2,
  p_shop_id IN NUMBER, p_effective_from IN DATE, p_effective_to IN DATE,
  p_rules_json IN CLOB, p_exclusions_json IN CLOB,
  p_actor_user_id IN NUMBER
);

PKG_SDMS_USERS.CREATE_USER_RECORD(
  p_username IN VARCHAR2, p_password_hash IN VARCHAR2,
  p_full_name IN VARCHAR2, p_email IN VARCHAR2,
  p_role_code IN VARCHAR2, p_shop_id IN NUMBER,
  p_actor_user_id IN NUMBER, p_user_id OUT NUMBER
);
PKG_SDMS_MEMBERSHIP.REGISTER_CUSTOMER(
  p_full_name IN VARCHAR2, p_phone IN VARCHAR2, p_email IN VARCHAR2,
  p_date_of_birth IN DATE, p_actor_user_id IN NUMBER, p_customer_id OUT NUMBER
);
PKG_SDMS_MEMBERSHIP.REGISTER_MEMBERSHIP(
  p_customer_id IN NUMBER, p_shop_id IN NUMBER,
  p_start_date IN DATE, p_end_date IN DATE,
  p_actor_user_id IN NUMBER, p_membership_id OUT NUMBER
);
PKG_SDMS_REPORTS.GET_SALES_TREND(
  p_shop_id IN NUMBER, p_start_date IN DATE, p_end_date IN DATE,
  p_rows OUT SYS_REFCURSOR
);
```

`p_password_hash` is produced by bcrypt in Node; the package never receives plaintext credentials. Authenticated actor, shop, and role are passed by Express from the verified server-side identity, never copied from request body fields. Other update/deactivate package procedures follow the same scalar/JSON and actor-ID convention.

### Node.js Thin bind pattern for `PROCESS_SALE`

The project uses `oracledb` 26.1.0 and does not initialize Thick mode, so the default Thin mode applies. JSON is passed as a JavaScript string bound to the PL/SQL CLOB parameter with `type: oracledb.STRING`; OUT binds specify direction/type/size. The package has no `COMMIT` or autonomous transaction. Express reads returned line rows on the same connection, then commits once; any package or read error rolls the connection back.

```js
const result = await connection.execute(`BEGIN
  PKG_SDMS_SALES.PROCESS_SALE(
    p_shop_id => :shopId, p_actor_user_id => :actorId,
    p_client_transaction_id => :transactionId, p_request_hash => :requestHash,
    p_customer_id => :customerId, p_payment_method => :paymentMethod,
    p_amount_received => :amountReceived, p_items_json => :itemsJson,
    p_sale_id => :saleId, p_receipt_number => :receiptNumber,
    p_subtotal => :subtotal, p_discount_amount => :discountAmount,
    p_total_amount => :totalAmount, p_change_amount => :changeAmount,
    p_currency_code => :currencyCode, p_discount_type => :discountType,
    p_discount_percent => :discountPercent, p_rule_id => :ruleId,
    p_rule_set_id => :ruleSetId, p_membership_months => :membershipMonths
  ); END;`, {
  shopId: { val: authenticatedShopId, type: oracledb.NUMBER },
  actorId: { val: authenticatedUserId, type: oracledb.NUMBER },
  transactionId: { val: clientTransactionId, type: oracledb.STRING, maxSize: 80 },
  requestHash: { val: canonicalSha256, type: oracledb.STRING, maxSize: 64 },
  customerId: { val: customerId, type: oracledb.NUMBER },
  paymentMethod: { val: paymentMethod, type: oracledb.STRING, maxSize: 20 },
  amountReceived: { val: amountReceived, type: oracledb.NUMBER },
  itemsJson: { val: JSON.stringify(validatedItemIdsAndQuantities), type: oracledb.STRING },
  saleId: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER },
  receiptNumber: { dir: oracledb.BIND_OUT, type: oracledb.STRING, maxSize: 40 },
  subtotal: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER },
  discountAmount: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER },
  totalAmount: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER },
  changeAmount: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER },
  currencyCode: { dir: oracledb.BIND_OUT, type: oracledb.STRING, maxSize: 3 },
  discountType: { dir: oracledb.BIND_OUT, type: oracledb.STRING, maxSize: 12 },
  discountPercent: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER },
  ruleId: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER },
  ruleSetId: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER },
  membershipMonths: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER }
});
// Read receipt details on this connection before commit; then commit once.
// catch (error) { await connection.rollback(); throw error; }
```

For report procedures, bind `p_rows OUT SYS_REFCURSOR` with `{ dir: oracledb.BIND_OUT, type: oracledb.CURSOR }`, fetch rows from the returned ResultSet, and close it. Bind all OUT values on every PL/SQL path, including handled errors.

For `PKG_SDMS_DISCOUNT.REPLACE_SET`, bind `p_rule_set_id IN OUT NUMBER` as `{ val: existingRuleSetId ?? null, dir: oracledb.BIND_INOUT, type: oracledb.NUMBER }`; bind `p_rules_json` and `p_exclusions_json` as JSON strings with `type: oracledb.STRING`. This avoids driver-specific user-defined collection types for both rule tiers and exclusion product IDs.

## Audit event policy

Audit only operational data: `SDMS_USERS` account metadata/role/shop/status changes; customer and membership create/update/status changes; catalogue changes and inventory adjustments; discount-set publication/replacement/exclusion changes; sale creation, void/reversal, detail, and stock changes; shared setting changes. Login success/failure events are emitted by Node authentication. Never log password hashes, raw tokens, card data, or secrets.

Audit triggers or package writes apply only to operational tables and existing `SDMS_USERS`; there are no triggers on `SDMS_BASKETS`, `SDMS_BASKET_LINES`, imported `SDMS_PRODUCTS`, campaigns, coupons, or staging tables. Audit writes are in the same transaction as the business operation, with no trigger commits. The actor/request context is set by a trusted package after Node authentication. Use safe per-table JSON snapshots; avoid full-row generic serialization of `SDMS_USERS` because it contains `PASSWORD_HASH`.

## API compatibility requirements before schema use

- Update `POST /api/shop/sales` to pass `clientTransactionId` and canonical request hash to `PKG_SDMS_SALES.PROCESS_SALE`; remove all direct sale/detail inserts, discount computation, and stock updates from Express. Keep JWT/bcrypt handling in Node and pass only server-verified actor/shop context.
- Update `/api/admin/discount-rules` reads and writes for normalized rule sets, child rules, and exclusions. Replace complete rule sets atomically through `PKG_SDMS_DISCOUNT`; never expose partial tier updates. The UI exclusion field must save catalog-product IDs against the relevant `RULE_ID`.
- Update catalogue APIs and UI for mandatory price and `TRACK_INVENTORY`; tracked inventory requires stock. POS must not infer a product from imported `SDMS_PRODUCTS` without an active `SDMS_PRODUCT_CATALOG` row.
- Update POS/report response models for currency and rule-set/rule provenance. Format operational amounts using each sale's stored currency code. Keep historical displays in source units absent verified source currency.
- Migrate runtime database access away from schema-owner direct DML (or enforce equivalent grants) so rule integrity and the package-only sale writer cannot be bypassed by alternate app SQL.
- Add API integration and concurrency tests after schema/package installation: duplicate request race, conflicting idempotency key, overlapping rule-set publication race, stock oversell race, shop/cashier mismatch, excluded item, exact subtotal reconciliation, audit rollback, and currency persistence.

## Application of DDL and code

Oracle DDL auto-commits. The ten-table script includes a preflight that stops if target names already exist. Review and back up first. Package specifications/bodies and audit triggers are a separate follow-up deliverable and must compile only after these table definitions are approved. No migration, package, trigger, or data write has been executed for this review.
