# SDMS Customer Data and Dashboard Cleanup Report

Date: 12 December 2026

This report is superseded by [the final international standardization report](SDMS_FINAL_INTERNATIONAL_STANDARDIZATION_REPORT.md), which records the later demo-data transformation and current verification results. The earlier audit findings and the no-guessing phone policy remain relevant.

## Current contact-data state

The authoritative source remains `SMARTDISCOUNT.APP_CUSTOMERS`. All 240 rows are marked `DEMO_SEED='Y'`; the table's IDs and relationships were retained.

- All 240 previous `example.test` email values were replaced with unique lowercase Gmail/Yahoo-shaped fictional sample addresses derived from the newly generated English/French display names. They are explicitly marked as samples in the UI. No mailbox ownership or delivery is claimed.
- 97 existing numbers exactly matched the project's published fictional seed-phone list and passed country-aware E.164 validation; they remain marked sample/unverified.
- 143 invalid or unapproved phone values remain `NULL`, shown as pending verification. No replacement number was invented.
- The email lower-case unique index `APP_UQ_CUSTOMER_EMAIL_CI` remains valid. The backend and UI retain syntax, length, country-aware phone, and duplicate validation.
- Country, city, address, customer IDs, memberships, sales, and customer relationship references were not changed.

## Related operational changes

All 240 `APP_PRODUCTS` rows are marked demo seed. Their English product display names were derived from existing commodity and unit fields. Brand, description, category, shop, SKU, barcode, price, stock, product IDs, and relationship fields were preserved. Historical sale-detail product snapshots were left unchanged. The existing 20 category names were already English. The shop directory and all authentication/user records were preserved because they are not marked demo seed.

The earlier operational dashboard cleanup removed Dunnhumby basket summaries and presentation from operational dashboard pages. The separate historical dataset and read-only academic endpoints were not rewritten.

## Verification and limitations

Build and current API/test outcomes are recorded in the final standardization report. This project directory has no Git repository metadata, so tracked/staged status cannot be queried here. `.env` and the local rollback snapshot are covered by `.gitignore`; initialize Git only after reviewing the folder and secret-exclusion rules. No fresh installer was built or clean-Windows installation test performed.
