# SDMS Sales and Discount Implementation Report

## Delivered

- Preserved the existing `SalesPOS` and `APP_PKG_SALES.PROCESS_SALE` checkout path. No second sales system was introduced.
- Added `POST /api/shop/sales/quote`. It derives the shop from the authenticated Oracle user, reads active APP customer/membership/product data, validates stock, calculates rounded line values in Oracle SQL, resolves completed months with `APP_FN_COMPLETED_MONTHS`, and resolves the active rule through `APP_PKG_RULES.GET_MEMBERSHIP_RULE`.
- Oracle mode now uses the quote endpoint for displayed subtotal, eligible subtotal, membership rate and amount, and payable total. A stale or unavailable quote disables checkout. The sale package still revalidates price, membership policy, stock and payment inside its transaction at final checkout. Mock mode retains the local preview for development.
- The quote rejects inactive/missing products, invalid quantities, insufficient Oracle stock, duplicate active memberships, missing policy, and a shop-specific fallback mismatch with a clear business response. It ignores client prices and shop IDs. Tests cover forged shop input and prices.
- Added a product category filter to the POS catalogue. Existing customer search, product search, quantity/stock checks, cart, customer membership display, cashier payment selection, confirmation, transaction idempotency and receipt remain in place.
- Sale totals and sale-related stock movements, payments and audit are still written in one Oracle package transaction. Live rollback testing confirmed idempotent retry and rollback with the new triggers installed.
- The existing role-specific chatbot suggestions are retained. Cashiers see cashier examples, Shop Managers see assigned-shop examples, and Central Admin sees system-wide examples.

## Permissions and discount policy

- Cashier and Shop Manager are the only roles allowed to request a quote or complete a sale. API authentication resolves role/shop from Oracle; supplied frontend role/shop values do not grant access.
- `APP_CUSTOMERS` remains the operational customer source. Walk-in sales remain supported.
- Oracle's membership tiers are unchanged: 0–5 months 0%, 6–11 months 1%, 12–23 months 2%, 24–35 months 3%, and 36+ months 4%.
- Product exclusions use `APP_DISCOUNT_RULE_EXCLUSIONS`, and Oracle calculates each line amount with the same two-decimal rounding used by the sale package.
- No manual/exceptional cashier discount or manager approval workflow was added. The APP schema has no approval record, authorized approver, reason or manual discount relation. The UI continues to prevent cashier-entered rates and final totals. Adding manual approvals requires a reviewed schema/API design first.
- A complete active shop rule set takes precedence; absent one, the complete active global set is selected by `APP_PKG_RULES`. The existing live `APP_PKG_SALES` package has an earlier resolver that does not perform the same complete-set fallback. To avoid quoting a value that current checkout might calculate differently, the quote rejects a request when a shop set is active but `APP_PKG_RULES` resolves to a different global set. This remains a production checkout-policy blocker until the live APP sale package is updated and its rollback suite passes. The invalid legacy `PKG_SDMS_SALES` object was not changed.

## Verification performed

- Automated quote handler tests cover Oracle source prices, authenticated shop scoping, policy lookup, invalid quantity, stock shortage, unavailable policy and the existing checkout package mismatch guard.
- Live read-only HTTP test confirmed a Shop Manager quote returned `source: Oracle APP_PKG_RULES and APP operational records`; the request included a forged shop ID and an untrusted price, neither of which controlled the result.
- Live Oracle cashier sale package test created sale-related rows in an uncommitted transaction, retried the same client transaction ID, verified one sale/detail/payment/audit/movement, and rolled back. Product stock returned to its original value.
- Current application tests and build results are in [the final system test report](SDMS_FINAL_SYSTEM_TEST_REPORT.md).

## Remaining work

1. Review and authorize replacement of the live `APP_PKG_SALES` body so checkout and quote use the same complete-set resolver. No package source was applied as part of this task.
2. Decide whether manual discounts are a real business requirement. If yes, approve an explicit schema for reason, limits, approver, audit and sale linkage before implementation.
3. Test the installed Electron desktop end to end and deploy the central API before external tester release; neither is claimed complete here.
