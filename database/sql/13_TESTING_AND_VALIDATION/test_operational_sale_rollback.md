# Operational sale transaction test

The schema has no operational catalogue prices or authorized shop product mapping, so a live checkout test must not manufacture a sellable item. Run the sale processing integration test only in a restored/isolated test schema with operator-approved temporary catalogue data. Use a transaction savepoint, verify the 4% tier at 36 completed months, verify subtotal/discount/total and inventory, then roll back the fixture and sale together. Also test insufficient stock and mismatched idempotency hash. Do not run this test against live project business data.
