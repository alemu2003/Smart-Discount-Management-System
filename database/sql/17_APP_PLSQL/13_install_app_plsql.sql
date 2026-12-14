-- Additive APP business layer. Run only as SMARTDISCOUNT on XEPDB1.
-- Creates/replaces only the new APP_FN_*, APP_PKG_RULES, APP_PKG_OPERATIONS,
-- and APP_V_* objects. It does not change tables, sequences, data, or SDMS_* objects.
-- Existing APP_FN_COMPLETED_MONTHS and APP_PKG_SALES are dependencies and are untouched.
SET DEFINE OFF
SET SERVEROUTPUT ON
WHENEVER SQLERROR EXIT SQL.SQLCODE ROLLBACK

DECLARE L_CONFLICTS VARCHAR2(2000); L_COUNT NUMBER;
BEGIN
  SELECT LISTAGG(OBJECT_NAME||' '||OBJECT_TYPE,', ') WITHIN GROUP(ORDER BY OBJECT_NAME,OBJECT_TYPE)
    INTO L_CONFLICTS FROM USER_OBJECTS WHERE OBJECT_NAME IN (
      'APP_FN_MEMBERSHIP_DISCOUNT','APP_FN_DISCOUNT_AMOUNT','APP_FN_FINAL_SALE_TOTAL',
      'APP_FN_SALE_SUBTOTAL','APP_FN_PRODUCT_STOCK','APP_FN_MEMBERSHIP_ELIGIBLE',
      'APP_PKG_RULES','APP_PKG_OPERATIONS','APP_PKG_MAINTENANCE','APP_V_SALES_BY_SHOP','APP_V_MONTHLY_SALES',
      'APP_V_LOW_STOCK','APP_V_MEMBERSHIP_DISTRIBUTION','APP_V_SALE_RECEIPT');
  IF L_CONFLICTS IS NOT NULL THEN
    DBMS_OUTPUT.PUT_LINE('Existing APP objects will be replaced in place: '||L_CONFLICTS);
    DBMS_OUTPUT.PUT_LINE('No data objects are dropped; review source changes before continuing.');
  END IF;
  SELECT COUNT(*) INTO L_COUNT FROM USER_OBJECTS WHERE OBJECT_NAME='APP_FN_COMPLETED_MONTHS' AND OBJECT_TYPE='FUNCTION' AND STATUS='VALID';
  IF L_COUNT<>1 THEN
    RAISE_APPLICATION_ERROR(-20391,'Required APP_FN_COMPLETED_MONTHS function is missing or invalid.');
  END IF;
  SELECT COUNT(*) INTO L_COUNT FROM USER_OBJECTS WHERE OBJECT_NAME='APP_PKG_SALES' AND OBJECT_TYPE='PACKAGE' AND STATUS='VALID';
  IF L_COUNT<>1 THEN
    RAISE_APPLICATION_ERROR(-20392,'Required existing APP_PKG_SALES package is missing or invalid.');
  END IF;
END;
/

@@01_app_fn_membership_discount.sql
@@02_app_fn_discount_amount.sql
@@03_app_fn_final_sale_total.sql
@@04_app_fn_sale_subtotal.sql
@@05_app_fn_product_stock.sql
@@06_app_fn_membership_eligible.sql
@@07_app_pkg_rules_spec.sql
@@08_app_pkg_rules_body.sql
@@09_app_pkg_operations_spec.sql
@@10_app_pkg_operations_body.sql
@@16_app_pkg_maintenance_spec.sql
@@17_app_pkg_maintenance_body.sql
@@11_app_views.sql
@@12_verify_app_plsql.sql
