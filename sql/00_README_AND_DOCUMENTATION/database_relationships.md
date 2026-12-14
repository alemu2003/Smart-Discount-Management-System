# Database relationships

## Existing entities

- `SDMS_USERS.ROLE_ID` references `SDMS_ROLES.ROLE_ID`.
- `SDMS_USERS.SHOP_ID` references `SDMS_SHOPS.SHOP_ID` for assigned shop roles.
- `SDMS_PRODUCTS.PRODUCT_ID` references imported classification records only; it contains no operational sale price.
- Historical baskets reference `SDMS_HOUSEHOLDS`, `SDMS_STORES`, and imported product IDs. These links never connect to operational customers or shops.

## Approved operational relationships

- `SDMS_MEMBERSHIPS.CUSTOMER_ID` → `SDMS_CUSTOMERS.CUSTOMER_ID`; `SHOP_ID` → `SDMS_SHOPS.SHOP_ID`.
- `SDMS_PRODUCT_CATALOG.SHOP_ID` → `SDMS_SHOPS.SHOP_ID`; optional `SOURCE_PRODUCT_ID` → `SDMS_PRODUCTS.PRODUCT_ID`.
- `SDMS_DISCOUNT_RULE_SETS.SHOP_ID` optionally → `SDMS_SHOPS.SHOP_ID`; `CREATED_BY` → `SDMS_USERS.USER_ID`.
- `SDMS_DISCOUNT_RULES.RULE_SET_ID` and `RULE_TYPE` → a rule set. Exclusions reference one rule and one operational catalogue product.
- `SDMS_SALES` references shop, optional customer, cashier, and the applied rule/set provenance. `(SHOP_ID, CLIENT_TRANSACTION_ID)` is unique for idempotent requests.
- `SDMS_SALE_DETAILS` references the sale, shop catalogue product, and optional applied rule/set provenance.
- Audit and settings updater columns reference the existing application user table.

The live `SDMS_CUSTOMERS` table already matches the approved eight-column design. The continuation migration preserves its existing sequence, key, indexes, status check, and rows.

## Frontend fields v2

The additive `03_frontend_fields_v2.sql` adds nullable `COUNTRY`, `CITY`, and `ADDRESS` to existing customers without fabricating values. It creates `SDMS_CATEGORIES` with a unique name and required description, then links `SDMS_PRODUCT_CATALOG.CATEGORY_ID` to that table. The catalogue gains description, cost price, unit of measure, and reorder level, plus globally unique SKU and barcode constraints. New catalogue writes require all frontend fields; existing customer or catalogue rows are not rewritten by the migration.
