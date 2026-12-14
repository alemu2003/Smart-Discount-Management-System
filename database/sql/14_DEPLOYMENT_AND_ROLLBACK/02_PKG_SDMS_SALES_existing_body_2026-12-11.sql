-- Dated source preservation captured from USER_SOURCE on 2026-12-11.
-- This file is archival only. Do not run: it contains the existing package body definition.
PACKAGE BODY PKG_SDMS_SALES AS
  PROCEDURE PROCESS_SALE(
    p_shop_id IN NUMBER,p_actor_user_id IN NUMBER,
    p_client_transaction_id IN VARCHAR2,p_request_hash IN CHAR,
    p_customer_id IN NUMBER,p_payment_method IN VARCHAR2,
    p_amount_received IN NUMBER,p_items_json IN CLOB,
    p_sale_id OUT NUMBER,p_receipt_number OUT VARCHAR2,
    p_subtotal OUT NUMBER,p_discount_amount OUT NUMBER,
    p_total_amount OUT NUMBER,p_change_amount OUT NUMBER,
    p_currency_code OUT CHAR,p_discount_percent OUT NUMBER,
    p_membership_months OUT PLS_INTEGER
  ) IS
    CURSOR c_items IS
      SELECT PRODUCT_ID,SUM(QUANTITY) QUANTITY
        FROM JSON_TABLE(p_items_json,'$[*]' COLUMNS(
          PRODUCT_ID NUMBER PATH '$.productId' ERROR ON ERROR,
          QUANTITY NUMBER PATH '$.quantity' ERROR ON ERROR))
       GROUP BY PRODUCT_ID ORDER BY PRODUCT_ID;
    l_role VARCHAR2(30);l_actor_shop NUMBER;l_actor_status VARCHAR2(10);l_shop_status VARCHAR2(10);
    l_currency VARCHAR2(3);l_existing_hash CHAR(64);l_customer_status VARCHAR2(10);
    l_product_name VARCHAR2(200);l_unit_price NUMBER;l_stock NUMBER;l_track CHAR(1);
    l_line_subtotal NUMBER;l_line_discount NUMBER;l_line_total NUMBER;l_excluded NUMBER;
    l_membership_id NUMBER;l_membership_start DATE;l_membership_end DATE;
    l_rule_id NUMBER;l_rule_set_id NUMBER;l_discount_type VARCHAR2(12);
    l_line_count NUMBER:=0;l_received NUMBER;l_sale_date DATE:=SYSDATE;
    l_request_hash CHAR(64):=UPPER(TRIM(p_request_hash));
  BEGIN
    SAVEPOINT sdms_process_sale;
    IF p_shop_id IS NULL OR p_actor_user_id IS NULL OR p_client_transaction_id IS NULL
       OR LENGTH(p_client_transaction_id)>80 OR NOT REGEXP_LIKE(l_request_hash,'^[0-9A-F]{64}$')
       OR p_payment_method NOT IN ('Cash','Card','Mobile Money')
       OR p_amount_received IS NULL OR p_amount_received<0 OR p_items_json IS NULL THEN
      RAISE_APPLICATION_ERROR(-20301,'Sale request is incomplete or invalid.');
    END IF;
    SELECT R.ROLE_CODE,U.SHOP_ID,U.STATUS,S.STATUS INTO l_role,l_actor_shop,l_actor_status,l_shop_status
      FROM SDMS_USERS U JOIN SDMS_ROLES R ON R.ROLE_ID=U.ROLE_ID
      JOIN SDMS_SHOPS S ON S.SHOP_ID=U.SHOP_ID WHERE U.USER_ID=p_actor_user_id;
    IF l_actor_status<>'ACTIVE' OR l_shop_status<>'ACTIVE' OR l_role NOT IN ('SHOP_MANAGER','CASHIER')
       OR l_actor_shop<>p_shop_id THEN
      RAISE_APPLICATION_ERROR(-20302,'Sale actor is not authorized for this active shop.');
    END IF;

    BEGIN
      SELECT SALE_ID,RECEIPT_NUMBER,SUBTOTAL,DISCOUNT_AMOUNT,TOTAL_AMOUNT,CHANGE_AMOUNT,
             CURRENCY_CODE,APPLIED_DISCOUNT_PERCENT,MEMBERSHIP_MONTHS,REQUEST_HASH
        INTO p_sale_id,p_receipt_number,p_subtotal,p_discount_amount,p_total_amount,p_change_amount,
             p_currency_code,p_discount_percent,p_membership_months,l_existing_hash
        FROM SDMS_SALES WHERE SHOP_ID=p_shop_id AND CLIENT_TRANSACTION_ID=p_client_transaction_id;
      IF l_existing_hash<>l_request_hash THEN RAISE_APPLICATION_ERROR(-20303,'Sale retry key was reused for a different request.'); END IF;
      RETURN;
    EXCEPTION WHEN NO_DATA_FOUND THEN NULL;
    END;

    SELECT DBMS_LOB.SUBSTR(SETTING_VALUE,3,1) INTO l_currency
      FROM SDMS_SYSTEM_SETTINGS WHERE SETTING_KEY='OPERATIONAL_CURRENCY_CODE';
    IF l_currency IS NULL OR LENGTH(l_currency)<>3 OR l_currency<>UPPER(l_currency) THEN
      RAISE_APPLICATION_ERROR(-20304,'Operational currency setting is missing or invalid.');
    END IF;

    IF p_customer_id IS NOT NULL THEN
      SELECT STATUS INTO l_customer_status FROM SDMS_CUSTOMERS WHERE CUSTOMER_ID=p_customer_id;
      IF l_customer_status<>'ACTIVE' THEN RAISE_APPLICATION_ERROR(-20305,'Selected customer is inactive.'); END IF;
      PKG_SDMS_MEMBERSHIP.GET_ACTIVE_MEMBERSHIP(p_customer_id,p_shop_id,l_sale_date,
        l_membership_id,l_membership_start,l_membership_end,p_membership_months);
      IF l_membership_id IS NOT NULL THEN
        PKG_SDMS_DISCOUNT.GET_MEMBERSHIP_RATE(p_shop_id,p_membership_months,l_sale_date,
          p_discount_percent,l_rule_id,l_rule_set_id);
        l_discount_type:='MEMBERSHIP';
      END IF;
    END IF;
    p_discount_percent:=NVL(p_discount_percent,0);
    p_subtotal:=0;p_discount_amount:=0;

    -- Lock every distinct catalog row in ascending product order before totals or stock changes.
    FOR i IN c_items LOOP
      l_line_count:=l_line_count+1;
      IF i.PRODUCT_ID IS NULL OR i.QUANTITY IS NULL OR i.QUANTITY<=0 THEN
        RAISE_APPLICATION_ERROR(-20306,'Sale lines require a product and positive quantity.');
      END IF;
      BEGIN
        SELECT PRODUCT_NAME,UNIT_PRICE,TRACK_INVENTORY,STOCK_QUANTITY
          INTO l_product_name,l_unit_price,l_track,l_stock
          FROM SDMS_PRODUCT_CATALOG
         WHERE CATALOG_PRODUCT_ID=i.PRODUCT_ID AND SHOP_ID=p_shop_id AND STATUS='ACTIVE'
         FOR UPDATE;
      EXCEPTION WHEN NO_DATA_FOUND THEN RAISE_APPLICATION_ERROR(-20307,'A product is not active in the authenticated shop.');
      END;
      IF l_unit_price<=0 THEN RAISE_APPLICATION_ERROR(-20308,'Sellable product price must be positive.'); END IF;
      IF l_track='Y' AND (l_stock IS NULL OR i.QUANTITY>l_stock) THEN
        RAISE_APPLICATION_ERROR(-20309,'Insufficient tracked inventory for a selected product.');
      END IF;
      p_subtotal:=p_subtotal+ROUND(l_unit_price*i.QUANTITY,2);
      IF l_line_count>100 THEN RAISE_APPLICATION_ERROR(-20310,'A sale cannot exceed 100 distinct items.'); END IF;
    END LOOP;
    IF l_line_count=0 THEN RAISE_APPLICATION_ERROR(-20311,'A sale requires at least one item.'); END IF;
    p_subtotal:=ROUND(p_subtotal,2);

    -- Compute discount and final line amounts from locked database prices and rule provenance.
    FOR i IN c_items LOOP
      SELECT PRODUCT_NAME,UNIT_PRICE INTO l_product_name,l_unit_price
        FROM SDMS_PRODUCT_CATALOG WHERE CATALOG_PRODUCT_ID=i.PRODUCT_ID AND SHOP_ID=p_shop_id;
      l_line_subtotal:=ROUND(l_unit_price*i.QUANTITY,2);l_line_discount:=0;
      IF l_rule_id IS NOT NULL THEN
        SELECT COUNT(*) INTO l_excluded FROM SDMS_DISCOUNT_RULE_EXCLUSIONS
         WHERE RULE_ID=l_rule_id AND CATALOG_PRODUCT_ID=i.PRODUCT_ID;
        IF l_excluded=0 THEN l_line_discount:=FN_CALCULATE_DISCOUNT_AMOUNT(l_line_subtotal,p_discount_percent); END IF;
      END IF;
      p_discount_amount:=p_discount_amount+l_line_discount;
    END LOOP;
    p_discount_amount:=ROUND(p_discount_amount,2);
    p_total_amount:=FN_CALCULATE_FINAL_TOTAL(p_subtotal,p_discount_amount);
    IF p_payment_method='Cash' THEN
      IF p_amount_received<p_total_amount THEN RAISE_APPLICATION_ERROR(-20312,'Cash received is less than the amount due.'); END IF;
      p_change_amount:=ROUND(p_amount_received-p_total_amount,2);
    ELSE
      IF ABS(p_amount_received-p_total_amount)>0.009 THEN RAISE_APPLICATION_ERROR(-20313,'Electronic payment must equal the amount due.'); END IF;
      p_change_amount:=0;
    END IF;
    p_currency_code:=l_currency;

    p_receipt_number:='SD-'||TO_CHAR(p_shop_id)||'-'||SUBSTR(RAWTOHEX(SYS_GUID()),1,20);
    INSERT INTO SDMS_SALES(RECEIPT_NUMBER,CLIENT_TRANSACTION_ID,REQUEST_HASH,SALE_DATE,SHOP_ID,CUSTOMER_ID,CASHIER_USER_ID,
      STATUS,SUBTOTAL,DISCOUNT_AMOUNT,TOTAL_AMOUNT,CURRENCY_CODE,PAYMENT_METHOD,AMOUNT_RECEIVED,CHANGE_AMOUNT,
      DISCOUNT_TYPE,MEMBERSHIP_MONTHS,APPLIED_DISCOUNT_PERCENT,DISCOUNT_RULE_ID,RULE_SET_ID)
    VALUES(p_receipt_number,p_client_transaction_id,l_request_hash,SYSTIMESTAMP,p_shop_id,p_customer_id,p_actor_user_id,
      'COMPLETED',p_subtotal,p_discount_amount,p_total_amount,l_currency,p_payment_method,p_amount_received,p_change_amount,
      l_discount_type,p_membership_months,CASE WHEN l_rule_id IS NOT NULL THEN p_discount_percent END,l_rule_id,l_rule_set_id)
    RETURNING SALE_ID INTO p_sale_id;

    FOR i IN c_items LOOP
      SELECT PRODUCT_NAME,UNIT_PRICE,TRACK_INVENTORY INTO l_product_name,l_unit_price,l_track
        FROM SDMS_PRODUCT_CATALOG WHERE CATALOG_PRODUCT_ID=i.PRODUCT_ID AND SHOP_ID=p_shop_id;
      l_line_subtotal:=ROUND(l_unit_price*i.QUANTITY,2);l_line_discount:=0;
      IF l_rule_id IS NOT NULL THEN
        SELECT COUNT(*) INTO l_excluded FROM SDMS_DISCOUNT_RULE_EXCLUSIONS
         WHERE RULE_ID=l_rule_id AND CATALOG_PRODUCT_ID=i.PRODUCT_ID;
        IF l_excluded=0 THEN l_line_discount:=FN_CALCULATE_DISCOUNT_AMOUNT(l_line_subtotal,p_discount_percent); END IF;
      END IF;
      l_line_total:=FN_CALCULATE_FINAL_TOTAL(l_line_subtotal,l_line_discount);
      INSERT INTO SDMS_SALE_DETAILS(SALE_ID,CATALOG_PRODUCT_ID,PRODUCT_NAME_SNAPSHOT,QUANTITY,UNIT_PRICE,
        LINE_SUBTOTAL,DISCOUNT_AMOUNT,DISCOUNT_PERCENT,DISCOUNT_RULE_ID,RULE_SET_ID,LINE_TOTAL)
      VALUES(p_sale_id,i.PRODUCT_ID,l_product_name,i.QUANTITY,l_unit_price,l_line_subtotal,l_line_discount,
        CASE WHEN l_rule_id IS NOT NULL AND l_excluded=0 THEN p_discount_percent END,
        CASE WHEN l_rule_id IS NOT NULL AND l_excluded=0 THEN l_rule_id END,
        CASE WHEN l_rule_id IS NOT NULL AND l_excluded=0 THEN l_rule_set_id END,l_line_total);
      IF l_track='Y' THEN
        UPDATE SDMS_PRODUCT_CATALOG SET STOCK_QUANTITY=STOCK_QUANTITY-i.QUANTITY,UPDATED_AT=SYSTIMESTAMP
         WHERE CATALOG_PRODUCT_ID=i.PRODUCT_ID AND SHOP_ID=p_shop_id;
      END IF;
    END LOOP;

    INSERT INTO SDMS_AUDIT_LOG(ACTOR_USER_ID,ACTION_CODE,TABLE_NAME,ROW_KEY,NEW_VALUES)
    VALUES(p_actor_user_id,'SALE','SDMS_SALES',TO_CHAR(p_sale_id),
      JSON_OBJECT('RECEIPT_NUMBER' VALUE p_receipt_number,'SHOP_ID' VALUE p_shop_id,
        'SUBTOTAL' VALUE p_subtotal,'DISCOUNT_AMOUNT' VALUE p_discount_amount,
        'TOTAL_AMOUNT' VALUE p_total_amount,'CURRENCY_CODE' VALUE l_currency RETURNING CLOB));
  EXCEPTION
    WHEN DUP_VAL_ON_INDEX THEN
      ROLLBACK TO sdms_process_sale;
      BEGIN
        SELECT SALE_ID,RECEIPT_NUMBER,SUBTOTAL,DISCOUNT_AMOUNT,TOTAL_AMOUNT,CHANGE_AMOUNT,
               CURRENCY_CODE,APPLIED_DISCOUNT_PERCENT,MEMBERSHIP_MONTHS,REQUEST_HASH
          INTO p_sale_id,p_receipt_number,p_subtotal,p_discount_amount,p_total_amount,p_change_amount,
               p_currency_code,p_discount_percent,p_membership_months,l_existing_hash
          FROM SDMS_SALES WHERE SHOP_ID=p_shop_id AND CLIENT_TRANSACTION_ID=p_client_transaction_id;
        IF l_existing_hash<>l_request_hash THEN RAISE_APPLICATION_ERROR(-20303,'Sale retry key was reused for a different request.'); END IF;
        RETURN;
      EXCEPTION WHEN NO_DATA_FOUND THEN RAISE;
      END;
    WHEN OTHERS THEN ROLLBACK TO sdms_process_sale; RAISE;
  END PROCESS_SALE;

  PROCEDURE CANCEL_SALE(p_sale_id IN NUMBER,p_actor_user_id IN NUMBER,p_reason IN VARCHAR2) IS
    CURSOR c_lines IS
      SELECT CATALOG_PRODUCT_ID,QUANTITY FROM SDMS_SALE_DETAILS
       WHERE SALE_ID=p_sale_id ORDER BY CATALOG_PRODUCT_ID;
    l_shop NUMBER;l_cashier NUMBER;l_sale_status VARCHAR2(12);
    l_role VARCHAR2(30);l_actor_shop NUMBER;l_actor_status VARCHAR2(10);
    l_track CHAR(1);l_old_rows NUMBER:=0;
  BEGIN
    SAVEPOINT sdms_cancel_sale;
    IF p_reason IS NULL OR LENGTH(TRIM(p_reason))<3 OR LENGTH(TRIM(p_reason))>500 THEN
      RAISE_APPLICATION_ERROR(-20320,'A cancellation reason from 3 to 500 characters is required.');
    END IF;
    SELECT SHOP_ID,CASHIER_USER_ID,STATUS INTO l_shop,l_cashier,l_sale_status
      FROM SDMS_SALES WHERE SALE_ID=p_sale_id FOR UPDATE;
    SELECT R.ROLE_CODE,U.SHOP_ID,U.STATUS INTO l_role,l_actor_shop,l_actor_status
      FROM SDMS_USERS U JOIN SDMS_ROLES R ON R.ROLE_ID=U.ROLE_ID WHERE U.USER_ID=p_actor_user_id;
    IF l_actor_status<>'ACTIVE' OR l_actor_shop<>l_shop
       OR (l_role='CASHIER' AND l_cashier<>p_actor_user_id)
       OR l_role NOT IN ('CASHIER','SHOP_MANAGER') THEN
      RAISE_APPLICATION_ERROR(-20321,'Actor is not authorized to cancel this shop sale.');
    END IF;
    IF l_sale_status<>'COMPLETED' THEN RAISE_APPLICATION_ERROR(-20322,'Only a completed sale can be cancelled once.'); END IF;
    FOR l IN c_lines LOOP
      SELECT TRACK_INVENTORY INTO l_track FROM SDMS_PRODUCT_CATALOG
       WHERE CATALOG_PRODUCT_ID=l.CATALOG_PRODUCT_ID AND SHOP_ID=l_shop FOR UPDATE;
      IF l_track='Y' THEN
        UPDATE SDMS_PRODUCT_CATALOG SET STOCK_QUANTITY=STOCK_QUANTITY+l.QUANTITY,UPDATED_AT=SYSTIMESTAMP
         WHERE CATALOG_PRODUCT_ID=l.CATALOG_PRODUCT_ID AND SHOP_ID=l_shop;
      END IF;
      l_old_rows:=l_old_rows+1;
    END LOOP;
    IF l_old_rows=0 THEN RAISE_APPLICATION_ERROR(-20323,'Sale has no detail lines and cannot be cancelled.'); END IF;
    UPDATE SDMS_SALES SET STATUS='CANCELLED' WHERE SALE_ID=p_sale_id;
    INSERT INTO SDMS_AUDIT_LOG(ACTOR_USER_ID,ACTION_CODE,TABLE_NAME,ROW_KEY,NEW_VALUES)
    VALUES(p_actor_user_id,'UPDATE','SDMS_SALES',TO_CHAR(p_sale_id),
      JSON_OBJECT('STATUS' VALUE 'CANCELLED','REASON' VALUE TRIM(p_reason) RETURNING CLOB));
  EXCEPTION WHEN NO_DATA_FOUND THEN RAISE_APPLICATION_ERROR(-20324,'Sale, actor, or sale product was not found.');
    WHEN OTHERS THEN ROLLBACK TO sdms_cancel_sale; RAISE;
  END CANCEL_SALE;
END PKG_SDMS_SALES;
