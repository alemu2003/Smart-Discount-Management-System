-- ISOLATED TEST DATABASE ONLY. Uses a clearly marked temporary fixture price of 100.00.
-- The enclosing transaction is rolled back; sequence values may advance. Never run against
-- live operational data. Requires one active cashier and admin plus the approved global rule set.
SET SERVEROUTPUT ON
DECLARE
  l_admin NUMBER;l_cashier NUMBER;l_shop NUMBER;l_customer NUMBER;l_membership NUMBER;l_catalog NUMBER;
  l_sale NUMBER;l_receipt VARCHAR2(40);l_subtotal NUMBER;l_discount NUMBER;l_total NUMBER;l_change NUMBER;
  l_currency CHAR(3);l_rate NUMBER;l_months PLS_INTEGER;l_key VARCHAR2(80);l_hash CHAR(64):=RPAD('A',64,'A');
  l_stock NUMBER;l_rows NUMBER;l_failed BOOLEAN:=FALSE;
BEGIN
  SAVEPOINT sdms_sale_test;
  SELECT MIN(U.USER_ID) INTO l_admin FROM SDMS_USERS U JOIN SDMS_ROLES R ON R.ROLE_ID=U.ROLE_ID
   WHERE U.STATUS='ACTIVE' AND R.ROLE_CODE='CENTRAL_ADMIN';
  SELECT MIN(U.USER_ID),MIN(U.SHOP_ID) KEEP (DENSE_RANK FIRST ORDER BY U.USER_ID)
    INTO l_cashier,l_shop FROM SDMS_USERS U JOIN SDMS_ROLES R ON R.ROLE_ID=U.ROLE_ID
   WHERE U.STATUS='ACTIVE' AND R.ROLE_CODE='CASHIER' AND U.SHOP_ID IS NOT NULL;
  IF l_admin IS NULL OR l_cashier IS NULL OR l_shop IS NULL THEN RAISE_APPLICATION_ERROR(-20984,'Active test actors are unavailable.'); END IF;

  INSERT INTO SDMS_PRODUCT_CATALOG(SHOP_ID,PRODUCT_NAME,SKU,UNIT_PRICE,TRACK_INVENTORY,STOCK_QUANTITY,STATUS)
  VALUES(l_shop,'SDMS TEMPORARY ROLLBACK TEST','TST-'||SUBSTR(RAWTOHEX(SYS_GUID()),1,16),100,'Y',10,'ACTIVE')
  RETURNING CATALOG_PRODUCT_ID INTO l_catalog;
  PKG_SDMS_MEMBERSHIP.REGISTER_CUSTOMER('SDMS ROLLBACK SALE TEST '||SUBSTR(RAWTOHEX(SYS_GUID()),1,12),NULL,NULL,NULL,l_admin,l_customer);
  PKG_SDMS_MEMBERSHIP.REGISTER_MEMBERSHIP(l_customer,l_shop,ADD_MONTHS(TRUNC(SYSDATE),-36),NULL,l_admin,l_membership);
  l_key:='TEST-'||RAWTOHEX(SYS_GUID());

  PKG_SDMS_SALES.PROCESS_SALE(l_shop,l_cashier,l_key,l_hash,l_customer,'Cash',192,
    TO_CLOB('[{"productId":'||TO_CHAR(l_catalog)||',"quantity":2}]'),
    l_sale,l_receipt,l_subtotal,l_discount,l_total,l_change,l_currency,l_rate,l_months);
  IF l_subtotal<>200 OR l_rate<>4 OR l_discount<>8 OR l_total<>192 OR l_months<>36 OR l_change<>0 THEN
    RAISE_APPLICATION_ERROR(-20985,'Successful sale totals or membership tier are incorrect.');
  END IF;
  SELECT STOCK_QUANTITY INTO l_stock FROM SDMS_PRODUCT_CATALOG WHERE CATALOG_PRODUCT_ID=l_catalog;
  IF l_stock<>8 THEN RAISE_APPLICATION_ERROR(-20986,'Tracked inventory did not decrement atomically.'); END IF;

  -- A retry with the same key/hash returns the saved receipt and does not double-decrement stock.
  DECLARE l_sale2 NUMBER;l_receipt2 VARCHAR2(40);l_subtotal2 NUMBER;l_discount2 NUMBER;l_total2 NUMBER;
    l_change2 NUMBER;l_currency2 CHAR(3);l_rate2 NUMBER;l_months2 PLS_INTEGER;
  BEGIN
    PKG_SDMS_SALES.PROCESS_SALE(l_shop,l_cashier,l_key,l_hash,l_customer,'Cash',192,
      TO_CLOB('[{"productId":'||TO_CHAR(l_catalog)||',"quantity":2}]'),
      l_sale2,l_receipt2,l_subtotal2,l_discount2,l_total2,l_change2,l_currency2,l_rate2,l_months2);
    IF l_sale2<>l_sale OR l_receipt2<>l_receipt THEN RAISE_APPLICATION_ERROR(-20987,'Idempotent retry did not return the saved receipt.'); END IF;
  END;
  SELECT STOCK_QUANTITY INTO l_stock FROM SDMS_PRODUCT_CATALOG WHERE CATALOG_PRODUCT_ID=l_catalog;
  IF l_stock<>8 THEN RAISE_APPLICATION_ERROR(-20988,'Idempotent retry changed stock.'); END IF;

  -- Reusing a key for different request contents must be rejected.
  BEGIN
    PKG_SDMS_SALES.PROCESS_SALE(l_shop,l_cashier,l_key,RPAD('B',64,'B'),l_customer,'Cash',192,
      TO_CLOB('[{"productId":'||TO_CHAR(l_catalog)||',"quantity":2}]'),
      l_sale,l_receipt,l_subtotal,l_discount,l_total,l_change,l_currency,l_rate,l_months);
    RAISE_APPLICATION_ERROR(-20989,'Changed request hash was accepted.');
  EXCEPTION WHEN OTHERS THEN
    IF SQLCODE=-20989 THEN RAISE; END IF;
    IF SQLCODE<>-20303 THEN RAISE; END IF;
  END;

  -- Insufficient stock is rejected with no additional sale row or stock mutation.
  BEGIN
    PKG_SDMS_SALES.PROCESS_SALE(l_shop,l_cashier,'TEST-'||RAWTOHEX(SYS_GUID()),RPAD('C',64,'C'),l_customer,'Cash',9900,
      TO_CLOB('[{"productId":'||TO_CHAR(l_catalog)||',"quantity":99}]'),
      l_sale,l_receipt,l_subtotal,l_discount,l_total,l_change,l_currency,l_rate,l_months);
    RAISE_APPLICATION_ERROR(-20990,'Insufficient stock sale was accepted.');
  EXCEPTION WHEN OTHERS THEN
    IF SQLCODE=-20990 THEN RAISE; END IF;
    IF SQLCODE<>-20309 THEN RAISE; END IF;
  END;

  SELECT STOCK_QUANTITY INTO l_stock FROM SDMS_PRODUCT_CATALOG WHERE CATALOG_PRODUCT_ID=l_catalog;
  SELECT COUNT(*) INTO l_rows FROM SDMS_SALES WHERE SALE_ID=l_sale;
  IF l_stock<>8 OR l_rows<>1 THEN RAISE_APPLICATION_ERROR(-20991,'Failed sale left an unexpected write.'); END IF;

  ROLLBACK TO sdms_sale_test;
  DBMS_OUTPUT.PUT_LINE('PASS membership discount, receipt totals, idempotency, and failed-sale rollback; test rows rolled back.');
END;
/
