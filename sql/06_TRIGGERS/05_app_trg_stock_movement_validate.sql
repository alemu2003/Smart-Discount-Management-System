-- Actual SMARTDISCOUNT.XEPDB1 DDL extracted with DBMS_METADATA.GET_DDL.
-- Trigger: APP_TRG_STOCK_MOVEMENT_VALIDATE; table: APP_STOCK_MOVEMENTS; timing: BEFORE EACH ROW; event: INSERT OR UPDATE.
-- Enabled status: ENABLED; compilation status: VALID; USER_ERRORS rows: 0.
-- Purpose: APP_TRG_STOCK_MOVEMENT_VALIDATE BEFORE INSERT OR UPDATE ON APP_STOCK_MOVEMENTS FOR EACH ROW
-- Source extraction is documentation only; do not execute without a separate reviewed deployment approval.
CREATE OR REPLACE EDITIONABLE TRIGGER "SMARTDISCOUNT"."APP_TRG_STOCK_MOVEMENT_VALIDATE" 
BEFORE INSERT OR UPDATE ON APP_STOCK_MOVEMENTS
FOR EACH ROW
BEGIN
  -- Constrain movement direction to its documented operational meaning.
  IF :NEW.MOVEMENT_TYPE IN ('RECEIPT','RETURN','TRANSFER_IN','OPENING_BALANCE')
     AND :NEW.QUANTITY_DELTA <= 0 THEN
    RAISE_APPLICATION_ERROR(-20063, 'Receipt, return, transfer-in and opening-balance movements must increase stock.');
  ELSIF :NEW.MOVEMENT_TYPE IN ('SALE','TRANSFER_OUT')
     AND :NEW.QUANTITY_DELTA >= 0 THEN
    RAISE_APPLICATION_ERROR(-20064, 'Sale and transfer-out movements must decrease stock.');
  END IF;
END;
/
ALTER TRIGGER "SMARTDISCOUNT"."APP_TRG_STOCK_MOVEMENT_VALIDATE" ENABLE;
