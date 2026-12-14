# SDMS Chatbot Oracle Completion Report

Date: 12 December 2026

## Completed

- Kept the chatbot mounted once at the authenticated application root. It remains absent before login, survives page navigation, supports open/minimize/close/reopen, and clears the in-memory chat when the user logs out.
- Added role-specific welcome text and suggested questions for Central Admin, Shop Manager, and Cashier. Chat input is capped at 1,200 characters; empty sends remain disabled; loading and alert semantics are exposed accessibly.
- Replaced the `Local AI` label and demo/Oracle conditional footer with Oracle-backed labeling.
- Added fixed Oracle query intents for today's completed sales, current-month sales, and low-stock products. Existing approved intents cover active shops, registered customer count, memberships, discounts granted, weekly sales, best sellers, and top shops.
- All non-admin fixed sales queries bind the shop from the authenticated server session. Cashier sales also bind the authenticated user. Product and membership queries use the authenticated shop. Frontend-provided role, shop, and user values are not accepted as authority.
- Membership rate questions with an explicit completed-month value from a shop-scoped account call `APP_PKG_RULES.GET_MEMBERSHIP_RULE`; the chatbot no longer calculates membership rates in JavaScript. The procedure resolves the effective complete shop override or global default.
- Oracle query results are formatted directly from returned rows instead of being passed to Ollama for paraphrasing. Model-generated help/availability text is not returned as factual answers. Unsupported database requests must pass the one-table, read-only, bind-only validator or are rejected.
- Added a safe Oracle connectivity error classifier and a clear HTTP 503 message. No fallback to mock or local business data was added.
- The chatbot schema allowlist includes the approved APP suppliers and notifications tables; protected fields remain filtered. Operational customers come only from `APP_CUSTOMERS`; historical baskets remain separate.

## API and authorization

- `POST /api/chatbot/message` is authenticated with the existing Oracle-refreshed JWT middleware. The compatibility alias `POST /api/chatbot/query` remains.
- Database access reuses the existing Oracle pool. Fixed queries use binds; generated queries are limited to a single validated read-only `SELECT` and at most 50 rows.
- Central Admin can use approved system-wide intents. Shop Manager results are restricted to their assigned shop. Cashier sale results are restricted to both assigned shop and authenticated cashier. Cross-role system-wide shop-count requests return 403.
- Chat contents remain in React session memory. No chat history or business information is stored in localStorage. The pre-existing recently-used emoji preference still uses localStorage and is unrelated to business data.

## Files changed

- `backend/src/chatbot.cjs` — table allowlist, role-scoped fixed query intents, deterministic answers, Oracle connection error classification, and removal of JavaScript discount-rate computation.
- `backend/src/index.cjs` — Oracle-backed discount policy call, deterministic Oracle-result rendering, safe connection errors, and non-factual fallback responses.
- `frontend/src/App.jsx` — role-aware chat welcome/suggestions, Oracle labeling, capped input, loading text, and accessible error rendering.
- `tests/chatbot.test.cjs` — intent scope and Oracle error-classification tests; updated discount behavior expectation.
- `scripts/test_app_auth_roles_http.cjs` — read-only live Oracle checks for new summary intents and nonadmin denial.

No Oracle DDL or DML was executed by this work. The live integration test reported `databaseWrites: false`.

## Verification performed

- `node --check backend/src/chatbot.cjs` — passed.
- `node --check backend/src/index.cjs` — passed.
- `node --test tests/*.test.cjs` — 34 passed, 0 failed.
- `node scripts/test_app_auth_roles_http.cjs` — passed against configured Oracle mode. Confirmed Oracle Database answers for Central Admin, Manager, Cashier; today/month sales and low-stock responses; a live membership-policy result from `APP_PKG_RULES`; forged role rejection; and system-wide data denial for Manager and Cashier. No database writes.
- `npm.cmd run build` — passed. Vite emitted its existing large-chunk advisory (largest JS chunk about 735 kB minified).
- `npm.cmd run test:responsive` — could not run. Electron terminated because Windows ACLs deny its AppContainer sandbox access to `node_modules/electron/dist`. No ACL changes were made.

The Oracle HTTP test did not exercise a deliberately disconnected database. Connection classification is covered by unit tests. It also does not test login credentials; it issues short-lived JWTs for seeded users 1, 41, and 42.

## Remaining limitations

- Membership rate lookup works for Shop Manager and Cashier using their authenticated shop. Central Admin has no shop context in the chat endpoint; the assistant asks for a shop-scoped account instead of guessing which shop override applies. A customer-specific discount lookup is not implemented because it needs a verified customer-to-membership and shop resolution flow.
- General free-form questions may still use Ollama to propose a query, but only validated Oracle reads can return business records. Fixed role summaries do not depend on Ollama.
- Electron visual/responsive behavior remains unverified in this environment due to the installed Electron directory ACL restriction.
- Deliberate Oracle outage behavior was not integration-tested; the endpoint's safe 503 path is implemented and its classification has unit coverage.

Business-data answers use Oracle only. The chatbot does not read prototype/mock business data or silently fall back when Oracle is unavailable.


