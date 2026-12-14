# Operational procedures

Customer registration/update and membership registration, renewal, status transitions, and active-membership lookup are packaged in `09_MEMBERSHIP_MANAGEMENT/02_pkg_sdms_membership_spec.sql` and its body so actor authorization and audit writes stay with the data operations. Sale processing is in `05_PACKAGES/02_pkg_sdms_sales_spec.sql` and its body. Staging validation is the standalone, read-only `11_STAGING_AND_DATA_CLEANUP/03_pr_validate_staging_data.sql`.

No duplicate standalone wrappers are created around package procedures. No staging cleanup procedure is enabled without durable import-verification state.
