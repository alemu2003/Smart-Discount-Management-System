# Proposal Alignment

The UI is organized around the proposal's three login roles:
- Central ADMIN
- Shop Manager
- Cashier

The customer is a business entity, not a login role.

Operational modules represented in the UI:
1. Shops
2. Users
3. Customers
4. Categories
5. Products
6. Memberships
7. Discount Rules
8. Sales
9. Sale Details (to be captured as sale line items in the sale workflow/API integration)

The initial frontend uses sample records to demonstrate interactions. It does not claim that any sample data exists in the Oracle schema.

Historical Dunnhumby records must remain separate from operational customer, shop, cashier, membership and payment data. Do not fabricate missing historical facts.

Payment management is not a separate initial module in the proposal. Sales and sale status are in scope.
