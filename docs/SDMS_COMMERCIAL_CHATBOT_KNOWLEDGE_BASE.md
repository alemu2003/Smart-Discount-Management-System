# SDMS Commercial Chatbot Knowledge Base

This is a retrieval configuration for the existing Ollama integration. It is not model fine-tuning or training. `backend/src/commercialKnowledge.cjs` contains the concise entries used at runtime; the API normalizes common synonyms, retrieves relevant entries, adds them to the server-side system prompt, and continues to require Oracle for current figures. Authentication, the backend role, and the authenticated shop remain authoritative. The model cannot choose a different role or shop.

## Commercial concepts

For each topic, “Oracle source” names the operational evidence. Interpretations are limited to that evidence and authorized scope.

| Concept | Meaning | Why it matters | SDMS use and Oracle source | Plain-language explanation rule |
|---|---|---|---|---|
| Retail sales | A completed checkout | Measures recorded trading activity | `APP_SALES`, `APP_SALE_DETAILS`, `APP_PAYMENTS` | Separate completed transactions from attempts. |
| Revenue | Recorded completed-sale total after discounts | Measures sales value, not profit | `APP_SALES.TOTAL_AMOUNT`, configured currency in `APP_SYSTEM_SETTINGS` | State currency and period; never call revenue profit. |
| Sales quantity | Units recorded on completed sale lines | Measures demand by units | `APP_SALE_DETAILS.QUANTITY` | State period and authorized shop/cashier scope. |
| Average transaction value | Completed revenue divided by completed transactions | Summarizes typical recorded basket value | `APP_SALES.TOTAL_AMOUNT`, `SALE_ID` | Explain the formula and period; omit if count is zero. |
| Product performance | Product units and/or sale value | Compares observed demand and contribution | Completed `APP_SALES` joined to `APP_SALE_DETAILS` and `APP_PRODUCTS` | Say whether rank is by units or revenue. |
| Product profitability | Revenue less attributable cost | May help assess margin | `APP_PRODUCTS.COST_PRICE` plus sale lines, subject to complete/current cost data | Do not report profit or margin until cost coverage and timing are verified. |
| Customer registration | Operational customer record | Supports lookup and customer-linked activity | `APP_CUSTOMERS` | This is the only operational customer source; never use `SDMS_CUSTOMERS`. |
| Membership | Dated relationship between customer and shop | Supports eligibility and loyalty reporting | `APP_MEMBERSHIPS` joined to `APP_CUSTOMERS` | Check both status and effective dates. |
| Membership duration | Completed calendar months from membership start | Selects configured tier | `APP_FN_COMPLETED_MONTHS`, `APP_PKG_RULES` | Oracle computes duration; do not estimate from days. |
| Membership benefits | Benefits configured for valid memberships | Communicates approved terms | `APP_DISCOUNT_RULE_SETS`, `APP_DISCOUNT_RULES`, exclusions | Describe only active/effective rules returned for the selected shop. |
| Discount eligibility | Whether customer, membership, products, sale and active policy qualify | Prevents unsupported savings | `APP_PKG_RULES`, memberships and exclusions | Oracle decides at checkout; customer status alone is insufficient. |
| Discount percentage | Configured proportional rate | Explains the applied policy | `APP_DISCOUNT_RULES.DISCOUNT_PERCENT`, `APP_SALES.DISCOUNT_PERCENT` | Report the applied/configured rate, not a guessed tier. |
| Discount amount | Recorded currency reduction | Shows savings and reconciles totals | `APP_SALES.DISCOUNT_AMOUNT`, `APP_DISCOUNT_APPLICATIONS` | Use the saved amount and currency. |
| Subtotal | Sale-line value before discount | Basis for discount and reconciliation | `APP_SALES.SUBTOTAL`, `APP_SALE_DETAILS.LINE_SUBTOTAL` | State whether it is the whole basket or eligible subtotal. |
| Final sale total | Amount payable after recorded discount | Reconciles checkout/payment | `APP_SALES.TOTAL_AMOUNT`, `APP_PAYMENTS` | Use the completed Oracle sale amount. |
| Stock availability | Recorded quantity for inventory-tracked product | Prevents unavailable sales | `APP_PRODUCTS.STOCK_QUANTITY`, `TRACK_INVENTORY` | Treat display as current at query time; checkout rechecks stock. |
| Low stock | Tracked quantity at/below reorder threshold | Flags items for review | `APP_PRODUCTS.STOCK_QUANTITY`, `REORDER_LEVEL`, `APP_V_LOW_STOCK` | A threshold warning is not a purchase order or forecast. |
| Inventory movement | Recorded stock change with type and balances | Supports stock traceability | `APP_STOCK_MOVEMENTS` | Only recorded events are evidence; never invent history. |
| Sales trends | Measures grouped by calendar period | Shows changes in observed activity | `APP_V_MONTHLY_SALES` or date-filtered `APP_SALES` | Compare equal periods/scopes; do not predict from a short trend. |
| Best-selling products | Products ranked by units or revenue | Identifies observed demand | Sale details joined to completed sales | Name metric, period and scope. |
| Slow-moving products | Relatively low recorded movement in a period | Helps prioritize review | Products compared with completed sale details | Low recent sales do not prove future demand will remain low. |
| Shop performance | Authorized operational measures for one or more shops | Enables management review | `APP_SALES`, `SDMS_SHOPS` | Managers are confined to assigned shop; only Central Admin gets system-wide comparison. |
| Cashier operations | Permitted checkout and own transaction work | Supports reliable service and accountability | Authenticated `SDMS_USERS`, `APP_SALES.CASHIER_USER_ID`, payments | Never expose another cashier's transaction details. |
| Manager responsibilities | Permitted management of assigned shop | Keeps duties scoped | Authenticated user/shop and APP operational records | Never honor a frontend-supplied shop scope. |
| Central Admin responsibilities | Authorized system-wide administration | Supports configuration and oversight | Existing `SDMS_USERS`, `SDMS_ROLES`, `SDMS_SHOPS`, APP tables | Never disclose credentials or protected identity fields. |
| Sales reports | Date-filtered completed transaction summaries | Helps review activity | `APP_SALES`, details, payments | Check dates, currency, status, shop and cashier filters. |
| Discount reports | Recorded discount use and amounts | Helps assess rule utilization | `APP_DISCOUNT_APPLICATIONS` joined to sales | Do not infer why a promotion caused a sale. |
| Customer activity | Registrations, memberships and linked sales | Summarizes recorded engagement | `APP_CUSTOMERS`, memberships and sales | Minimize personal details and respect role/shop scope. |
| Promotional discounts | Approved effective rules at global or shop scope | Makes promotions controlled | Rule sets, rules and exclusions | Do not combine incompatible rules; complete shop override takes precedence, otherwise complete global set. |
| Audit and transaction history | Recorded operations and linked transaction events | Supports traceability | `APP_AUDIT_LOG` and referenced APP records | Summarize authorized events; never output secrets. |
| Oracle connection status | Point-in-time backend reachability | Separates availability from business results | Authenticated API health check | A healthy check does not guarantee later operations. |
| Payment and change | Recorded payment method, received amount and change | Reconciles settlement entry | `APP_PAYMENTS` joined to sales | SDMS records payment details; it does not run a payment gateway. |

## Retrieval and response rules

- Normalize spelling, punctuation, date phrasing and common retail synonyms (for example turnover/revenue, buyer/customer, branch/shop, item/product, savings/discount).
- Retrieve a small set of concept entries by keyword overlap; no customer or transaction values are embedded in this knowledge file.
- Use fixed, reviewed Oracle queries for supported intents. Other model-proposed SQL remains single-table, read-only, bound, role-scoped, and column-allowlisted.
- Shop Manager requests are bound to the authenticated assigned shop. Cashier sales are also bound to the authenticated cashier. Central Admin system-wide data remains protected from non-admin roles.
- Separate retrieved Oracle facts from general suggestions. Never invent figures, comparisons, cause, forecast, discount rates or profit.
- Ollama unavailable/model missing is an explicit service error. Fixed intents and help that are served before the Ollama call remain available; general model classification requires the configured Ollama service.

## Fine-tuning

Fine-tuning is not justified for this retrieval-and-query design. If later evaluation establishes a need, first create a reviewed, privacy-scrubbed set of role-specific question/answer and intent examples, define held-out accuracy and authorization tests, and select an approved training method/model. Do not train on production customer data or secrets. No fine-tuning was performed for this task.
