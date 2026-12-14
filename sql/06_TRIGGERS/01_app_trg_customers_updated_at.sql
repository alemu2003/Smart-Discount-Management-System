-- Actual SMARTDISCOUNT.XEPDB1 DDL extracted with DBMS_METADATA.GET_DDL.
-- Trigger: APP_TRG_CUSTOMERS_UPDATED_AT; table: APP_CUSTOMERS; timing: BEFORE EACH ROW; event: UPDATE.
-- Enabled status: ENABLED; compilation status: VALID; USER_ERRORS rows: 0.
-- Purpose: APP_TRG_CUSTOMERS_UPDATED_AT BEFORE UPDATE ON APP_CUSTOMERS FOR EACH ROW
-- Source extraction is documentation only; do not execute without a separate reviewed deployment approval.
CREATE OR REPLACE EDITIONABLE TRIGGER "SMARTDISCOUNT"."APP_TRG_CUSTOMERS_UPDATED_AT" 
BEFORE UPDATE ON APP_CUSTOMERS
FOR EACH ROW
BEGIN
  -- Keep the modification timestamp authoritative even for direct updates.
  :NEW.UPDATED_AT := SYSTIMESTAMP;
END;
/
ALTER TRIGGER "SMARTDISCOUNT"."APP_TRG_CUSTOMERS_UPDATED_AT" ENABLE;
