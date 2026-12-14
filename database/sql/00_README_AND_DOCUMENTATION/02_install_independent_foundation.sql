-- Safe objects with no dependency on the missing operational tables.
-- This file may be executed before the operational continuation migration.
WHENEVER SQLERROR EXIT SQL.SQLCODE ROLLBACK
@@../03_FUNCTIONS/04_fn_completed_membership_months.sql
@@../03_FUNCTIONS/02_fn_calculate_discount_amount.sql
@@../03_FUNCTIONS/03_fn_calculate_final_total.sql
@@../03_FUNCTIONS/01_fn_approved_membership_rate.sql
@@../11_STAGING_AND_DATA_CLEANUP/03_pr_validate_staging_data.sql
@@../11_STAGING_AND_DATA_CLEANUP/02_pkg_sdms_staging_spec.sql
@@../11_STAGING_AND_DATA_CLEANUP/01_pkg_sdms_staging_body.sql
PROMPT Independent SDMS foundation functions compiled.
