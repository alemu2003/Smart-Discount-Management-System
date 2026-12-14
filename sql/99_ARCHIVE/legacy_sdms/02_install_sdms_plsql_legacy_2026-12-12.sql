-- Safe operational install path. SQL Developer: Run Script (F5).
-- This prepared script does not run automatically and has NOT been executed.
-- A typed confirmation is not backup verification: a DBA must verify a
-- recoverable backup before an operator runs any DDL in this file.
--
-- PKG_SDMS_SALES is intentionally excluded. The live schema has an INVALID
-- package body without a specification. No CREATE OR REPLACE, DROP, or
-- package compilation is issued for that object. See the dated blocker review.
SET SERVEROUTPUT ON
SET DEFINE ON
WHENEVER SQLERROR EXIT SQL.SQLCODE ROLLBACK
ACCEPT backup_confirmation CHAR PROMPT 'After DBA verification of a recoverable backup, enter VERIFIED_BACKUP: '
DECLARE
  l_conflicts VARCHAR2(2000);
BEGIN
  IF NVL(UPPER(TRIM('&backup_confirmation')),'NO') <> 'VERIFIED_BACKUP' THEN
    RAISE_APPLICATION_ERROR(-20999,'Verified backup confirmation was not supplied; no installation was run.');
  END IF;

  -- Fail closed if any table/sequence explicitly created by the continuation
  -- exists. The continuation also checks every named constraint/index.
  SELECT LISTAGG(OBJECT_NAME||' '||OBJECT_TYPE,', ')
           WITHIN GROUP (ORDER BY OBJECT_NAME,OBJECT_TYPE)
    INTO l_conflicts
    FROM USER_OBJECTS
   WHERE OBJECT_NAME IN (
     'SDMS_MEMBERSHIPS','SDMS_PRODUCT_CATALOG','SDMS_DISCOUNT_RULE_SETS',
     'SDMS_CATEGORIES',
     'SDMS_DISCOUNT_RULES','SDMS_DISCOUNT_RULE_EXCLUSIONS','SDMS_SALES',
     'SDMS_SALE_DETAILS','SDMS_AUDIT_LOG','SDMS_SYSTEM_SETTINGS',
     'SEQ_SDMS_MEMBERSHIPS','SEQ_SDMS_PRODUCT_CATALOG',
     'SEQ_SDMS_CATEGORIES',
     'SEQ_SDMS_DISCOUNT_RULE_SETS','SEQ_SDMS_DISCOUNT_RULES',
     'SEQ_SDMS_SALES','SEQ_SDMS_SALE_DETAILS','SEQ_SDMS_AUDIT_LOG',
     'PKG_SDMS_MEMBERSHIP','PKG_SDMS_DISCOUNT','PKG_SDMS_REPORTS',
     'FN_IS_MEMBERSHIP_ACTIVE','FN_GET_MEMBERSHIP_DISCOUNT'
   );
  IF l_conflicts IS NOT NULL THEN
    RAISE_APPLICATION_ERROR(-20998,
      'Existing target object(s); no install DDL issued. Classify them read-only before proceeding: '||l_conflicts);
  END IF;

  -- Reuse existing parent keys only when their referenced columns have an
  -- enabled, validated primary/unique constraint. No parent table is recreated.
  FOR r IN (SELECT 'SDMS_SHOPS' table_name,'SHOP_ID' column_name FROM DUAL UNION ALL
            SELECT 'SDMS_ROLES','ROLE_ID' FROM DUAL UNION ALL
            SELECT 'SDMS_USERS','USER_ID' FROM DUAL UNION ALL
            SELECT 'SDMS_CUSTOMERS','CUSTOMER_ID' FROM DUAL UNION ALL
            SELECT 'SDMS_PRODUCTS','PRODUCT_ID' FROM DUAL) LOOP
    DECLARE l_column_count NUMBER; l_key_count NUMBER;
    BEGIN
      SELECT COUNT(*) INTO l_column_count FROM USER_TAB_COLUMNS
       WHERE TABLE_NAME=r.table_name AND COLUMN_NAME=r.column_name;
      IF l_column_count=0 THEN
        RAISE_APPLICATION_ERROR(-20997,'Required referenced column is missing: '||r.table_name||'.'||r.column_name);
      END IF;
      SELECT COUNT(*) INTO l_key_count
        FROM USER_CONSTRAINTS c
        JOIN USER_CONS_COLUMNS cc ON cc.CONSTRAINT_NAME=c.CONSTRAINT_NAME AND cc.TABLE_NAME=c.TABLE_NAME
       WHERE c.TABLE_NAME=r.table_name AND c.CONSTRAINT_TYPE IN ('P','U')
         AND c.STATUS='ENABLED' AND c.VALIDATED='VALIDATED'
         AND cc.COLUMN_NAME=r.column_name AND (SELECT COUNT(*) FROM USER_CONS_COLUMNS x
             WHERE x.CONSTRAINT_NAME=c.CONSTRAINT_NAME AND x.TABLE_NAME=c.TABLE_NAME)=1;
      IF l_key_count=0 THEN
        RAISE_APPLICATION_ERROR(-20996,'Required referenced column lacks a single-column enabled/validated primary or unique key: '||r.table_name||'.'||r.column_name);
      END IF;
    END;
  END LOOP;

  -- Do not turn the historical orphan-body issue into an implicit repair.
  SELECT LISTAGG(OBJECT_TYPE||' '||STATUS,', ')
           WITHIN GROUP (ORDER BY OBJECT_TYPE)
    INTO l_conflicts
    FROM USER_OBJECTS
   WHERE OBJECT_NAME='PKG_SDMS_SALES';
  DBMS_OUTPUT.PUT_LINE('PKG_SDMS_SALES current object(s): '||NVL(l_conflicts,'none')||' (untouched)');
  DBMS_OUTPUT.PUT_LINE('Preflight passed. The continuation still performs its full named-object preflight.');
END;
/

PROMPT === Add the nine absent operational tables and approved global membership tiers ===
@@../01_SCHEMA_AND_CONSTRAINTS/01_create_operational_tables_continuation.sql

PROMPT === Add v2 frontend customer, category, and catalogue fields ===
@@../01_SCHEMA_AND_CONSTRAINTS/03_frontend_fields_v2.sql

PROMPT === Membership package ===
@@../09_MEMBERSHIP_MANAGEMENT/02_pkg_sdms_membership_spec.sql
@@../09_MEMBERSHIP_MANAGEMENT/01_pkg_sdms_membership_body.sql
@@../03_FUNCTIONS/05_fn_is_membership_active.sql

PROMPT === Discount package ===
@@../08_DISCOUNT_MANAGEMENT/03_pkg_sdms_discount_spec.sql
@@../08_DISCOUNT_MANAGEMENT/02_pkg_sdms_discount_body.sql
@@../08_DISCOUNT_MANAGEMENT/01_fn_get_membership_discount.sql

PROMPT === Reporting package ===
@@../12_REPORTING_AND_ANALYTICS/02_pkg_sdms_reports_spec.sql
@@../12_REPORTING_AND_ANALYTICS/01_pkg_sdms_reports_body.sql

PROMPT === Compile and dependency verification; sales package remains blocked ===
@@03_verify_installation.sql
PROMPT Prepared operational schema, membership, discount and reporting install submitted.
PROMPT Review all output and run non-mutating/read-only validation scripts separately.
