-- Installs only the APP-prefixed business objects required by the Oracle backend.
-- Safe to rerun after review: CREATE OR REPLACE only replaces these two APP objects.
-- No table, sequence, user, role, shop, or existing SDMS object is altered.
SET DEFINE OFF
WHENEVER SQLERROR EXIT SQL.SQLCODE ROLLBACK

PROMPT Installing APP_FN_COMPLETED_MONTHS...
@@01_app_fn_completed_months.sql

PROMPT Installing APP_PKG_SALES specification...
@@02_app_pkg_sales_spec.sql

PROMPT Installing APP_PKG_SALES body...
@@03_app_pkg_sales_body.sql

PROMPT Installation statements completed. Run 05_verify_app_operational_objects.sql next.
