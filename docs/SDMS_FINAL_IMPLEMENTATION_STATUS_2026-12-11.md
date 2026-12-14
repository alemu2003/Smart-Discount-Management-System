# SDMS final implementation status — 2026-12-11

> Superseded by [SDMS final production readiness — 2026-12-12](SDMS_FINAL_PRODUCTION_READINESS_2026-12-12.md). This snapshot predates APP schema creation and the completed migration; its database-state and remaining-work sections are historical and do not describe the current system.

## Local data and frontend fixes

- The persistent demonstration dataset has 240 catalogue products. All have nonempty supermarket product names, unique SKUs/barcodes, category references, descriptions, department, commodity, brand, unit, RWF cost and selling prices, stock/reorder values, status, and creation/update timestamps. No price was copied from Dunnhumby history.
- The dataset has 240 fictional customer profiles across 40 African and European countries. All have country, city, phone, email and address. A read-only validation found 0 invalid or country-mismatched phone numbers after 48 stored mock numbers were repaired. A timestamped backup was retained.
- Country options are sourced from `libphonenumber-js` metadata and include 245 ISO country/territory entries. Customer create/edit validation uses the same library and stores E.164 phone values in the mock provider.
- All 20 seeded categories have distinct, meaningful descriptions. Product forms now expose description, category, unit, cost and selling price, stock and reorder level; save mappings carry these fields to the provider.
- The Oracle customer create/edit API now includes country, city and address and validates selected-country international phone numbers. It reports a schema-not-ready response if those additive columns have not been installed. Product presentation also maps a product name first, then available catalogue classification fields, instead of rendering an empty-name placeholder.

## Prepared Oracle migration

`database/sql/01_SCHEMA_AND_CONSTRAINTS/03_frontend_fields_v2.sql` is an additive continuation for the previously reviewed base migration. It adds nullable customer location columns, a described `SDMS_CATEGORIES` table seeded with the 20 approved categories, category/product links, and the product description, cost, unit and reorder fields. The deployment master calls it after the base operational tables.

No Oracle DDL or DML was run for this task. The existing database has 5,943 customers, including generated demo records with synthetic identifiers and contacts; these cannot be safely replaced or deterministically merged with the 240 local mock customer IDs without a reviewed mapping. The base operational tables remain absent. The current account still cannot verify a recoverable Oracle backup, and the preserved invalid orphan `PKG_SDMS_SALES` body remains a separate blocker. Therefore no mock records were imported and no application mode was switched to Oracle operational writes.

## Remaining work before end-to-end Oracle completion

- Have a DBA verify a recoverable backup and capture a fresh schema inventory.
- Review and run the additive base and v2 migrations through the documented operator gate; do not drop or replace any existing object.
- Prepare a deterministic ID-mapping importer that validates real shop and cashier references, handles the existing customer population, uses transactional batches, and proves idempotency and sale/stock reconciliation.
- Align all Oracle category/product/membership/discount/sales APIs to the final migration. The current Oracle schema has no operational catalogue, category, membership or sale tables, so CRUD, checkout, stock updates, receipts and operational reports cannot yet pass against Oracle.
- Execute authenticated three-role workflow, cross-shop, migration repeatability, PDF, analytics, persistence, responsive, production build and Electron startup checks after the database gate.

The documented schema and sales-package gates were preserved. Existing users, roles, shops, historical Dunnhumby data, staging tables, installer files and the orphan sales package body were not modified.
