-- DEPRECATED LEGACY SDMS-only installer. Do not run against the APP production schema.
-- The original file is archived at database/sql/99_ARCHIVE/legacy_sdms/02_install_sdms_plsql_legacy_2026-12-12.sql.
-- Current APP business objects: database/sql/17_APP_PLSQL/13_install_app_plsql.sql
SET SERVEROUTPUT ON
WHENEVER SQLERROR EXIT SQL.SQLCODE ROLLBACK
BEGIN
  RAISE_APPLICATION_ERROR(-20499,'Deprecated SDMS-only installer blocked. Use database/sql/17_APP_PLSQL/13_install_app_plsql.sql for the current APP layer.');
END;
/
