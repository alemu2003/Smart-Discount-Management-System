-- Actual SMARTDISCOUNT.XEPDB1 DDL extracted with DBMS_METADATA.GET_DDL.
-- Trigger: APP_TRG_PRODUCTS_UPDATED_AT; table: APP_PRODUCTS; timing: BEFORE EACH ROW; event: UPDATE.
-- Enabled status: ENABLED; compilation status: VALID; USER_ERRORS rows: 0.
-- Purpose: APP_TRG_PRODUCTS_UPDATED_AT BEFORE UPDATE ON APP_PRODUCTS FOR EACH ROW
-- Source extraction is documentation only; do not execute without a separate reviewed deployment approval.
CREATE OR REPLACE EDITIONABLE TRIGGER "SMARTDISCOUNT"."APP_TRG_PRODUCTS_UPDATED_AT" 
BEFORE UPDATE ON APP_PRODUCTS
FOR EACH ROW
BEGIN
  -- Product writes already maintain stock and catalogue timestamps in the API;
  -- this also covers approved database-side maintenance updates.
  :NEW.UPDATED_AT := SYSTIMESTAMP;
END;
/
ALTER TRIGGER "SMARTDISCOUNT"."APP_TRG_PRODUCTS_UPDATED_AT" ENABLE;
