# SDMS database business rules

## Membership discounts

| Completed calendar months | Rate |
|---:|---:|
| 0–5 | 0% |
| 6–11 | 1% |
| 12–23 | 2% |
| 24–35 | 3% |
| 36+ | 4% |

The physical rule row stores `MAX_MONTHS = 999` because the approved schema uses a three-digit numeric bound. The discount package treats that value as an open-ended sentinel for the final 36+ tier; it does not cap eligibility at month 999.

`FN_COMPLETED_MEMBERSHIP_MONTHS` counts whole calendar months and clamps month anniversaries with Oracle `ADD_MONTHS`. `FN_APPROVED_MEMBERSHIP_RATE` defines the approved tier mapping. Published membership rule sets in Oracle must contain the same five rows; the checkout package resolves a complete active shop override first, then one complete global set. Missing, overlapping, incomplete, or out of range rules produce errors. Customer age is not read by discount logic.

## Catalog and checkout

- Historical `SDMS_PRODUCTS` provides descriptions only. `SDMS_PRODUCT_CATALOG` provides shop-specific selling details, positive price, status, and explicit tracked/untracked inventory state.
- Checkout obtains shop and actor from database-backed authorization. The request provides product IDs and quantities, but no trusted prices, discounts, currency, cashier, or shop.
- Distinct catalogue rows lock in ascending ID order. The package validates active same-shop products, quantity, tracked stock, customer status, payment amount and active membership/rule state.
- Each completed sale stores totals, currency, membership duration, percentage, and discount rule/set provenance. Sale details store immutable product name/price snapshots and allocated line discounts.
- Sale requests require an idempotency key and SHA-256 request hash. Matching retries return the prior receipt; reuse with a different hash fails.
- The package never commits or rolls back the caller's transaction. It uses a savepoint and Express owns final commit/rollback.
- Completed-sale cancellation is not enabled: the approved detail schema does not snapshot inventory tracking mode or provide stock-movement/reversal records. A safe cancellation workflow needs an approved stock compensation model first.

## Membership and roles

- Customers are operational registrations and have no relationship to historical households.
- An active membership is valid on a sale date when status is `ACTIVE`, start date has arrived, and end date is null or not passed.
- An active customer/shop may not have overlapping active periods; registration serializes by locking the customer row.
- Central Admin may administer system-wide policy. Shop Managers may act within their assigned active shop. Cashiers may complete POS operations and cancel only their own shop's completed sale. Oracle package checks complement Express JWT checks.

## Data boundaries

- Operational tables are additive and separate from historical baskets and imported staging.
- Historical `STORE_ID` is never mapped to `SHOP_ID`; imported monetary values have no asserted currency.
- Staging validation is read only. Staging cleanup is excluded until a durable verified-import status process exists and a human explicitly approves the cleanup run.
