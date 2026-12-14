CREATE OR REPLACE PACKAGE BODY PKG_SDMS_MEMBERSHIP AS
  PROCEDURE ASSERT_MANAGER_SCOPE(p_actor_user_id NUMBER, p_shop_id NUMBER DEFAULT NULL) IS
    l_role VARCHAR2(30);
    l_actor_shop NUMBER;
    l_user_status VARCHAR2(10);
    l_shop_status VARCHAR2(10);
  BEGIN
    SELECT R.ROLE_CODE, U.SHOP_ID, U.STATUS
      INTO l_role, l_actor_shop, l_user_status
      FROM SDMS_USERS U JOIN SDMS_ROLES R ON R.ROLE_ID=U.ROLE_ID
     WHERE U.USER_ID=p_actor_user_id;
    IF l_user_status <> 'ACTIVE' OR l_role NOT IN ('CENTRAL_ADMIN','SHOP_MANAGER') THEN
      RAISE_APPLICATION_ERROR(-20101, 'Actor is not authorized for customer or membership management.');
    END IF;
    IF p_shop_id IS NOT NULL THEN
      SELECT STATUS INTO l_shop_status FROM SDMS_SHOPS WHERE SHOP_ID=p_shop_id;
      IF l_shop_status <> 'ACTIVE' THEN RAISE_APPLICATION_ERROR(-20102, 'Membership shop is inactive.'); END IF;
      IF l_role='SHOP_MANAGER' AND l_actor_shop <> p_shop_id THEN
        RAISE_APPLICATION_ERROR(-20103, 'Shop Manager cannot operate outside the assigned shop.');
      END IF;
    END IF;
  EXCEPTION
    WHEN NO_DATA_FOUND THEN RAISE_APPLICATION_ERROR(-20104, 'Actor or shop does not exist.');
  END ASSERT_MANAGER_SCOPE;

  PROCEDURE REGISTER_CUSTOMER(
    p_full_name IN VARCHAR2, p_phone IN VARCHAR2, p_email IN VARCHAR2,
    p_date_of_birth IN DATE, p_actor_user_id IN NUMBER, p_customer_id OUT NUMBER
  ) IS
    l_name VARCHAR2(150) := TRIM(p_full_name);
  BEGIN
    ASSERT_MANAGER_SCOPE(p_actor_user_id);
    IF l_name IS NULL OR LENGTH(l_name)>150 THEN RAISE_APPLICATION_ERROR(-20110, 'Customer name is required and limited to 150 characters.'); END IF;
    IF p_email IS NOT NULL AND (LENGTH(p_email)>150 OR NOT REGEXP_LIKE(p_email,'^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$')) THEN
      RAISE_APPLICATION_ERROR(-20111, 'Customer email is invalid.');
    END IF;
    INSERT INTO SDMS_CUSTOMERS(FULL_NAME,PHONE,EMAIL,DATE_OF_BIRTH,STATUS)
    VALUES(l_name,TRIM(p_phone),LOWER(TRIM(p_email)),TRUNC(p_date_of_birth),'ACTIVE')
    RETURNING CUSTOMER_ID INTO p_customer_id;
    INSERT INTO SDMS_AUDIT_LOG(ACTOR_USER_ID,ACTION_CODE,TABLE_NAME,ROW_KEY,NEW_VALUES)
    VALUES(p_actor_user_id,'INSERT','SDMS_CUSTOMERS',TO_CHAR(p_customer_id),
      JSON_OBJECT('FULL_NAME' VALUE l_name,'PHONE' VALUE TRIM(p_phone),'EMAIL' VALUE LOWER(TRIM(p_email)) RETURNING CLOB));
  END REGISTER_CUSTOMER;

  PROCEDURE UPDATE_CUSTOMER(
    p_customer_id IN NUMBER, p_full_name IN VARCHAR2, p_phone IN VARCHAR2,
    p_email IN VARCHAR2, p_date_of_birth IN DATE, p_status IN VARCHAR2,
    p_actor_user_id IN NUMBER
  ) IS
    l_old_name VARCHAR2(150);
    l_name VARCHAR2(150) := TRIM(p_full_name);
  BEGIN
    ASSERT_MANAGER_SCOPE(p_actor_user_id);
    IF l_name IS NULL OR LENGTH(l_name)>150 OR p_status NOT IN ('ACTIVE','INACTIVE') THEN
      RAISE_APPLICATION_ERROR(-20112, 'Customer name or status is invalid.');
    END IF;
    IF p_email IS NOT NULL AND (LENGTH(p_email)>150 OR NOT REGEXP_LIKE(p_email,'^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$')) THEN
      RAISE_APPLICATION_ERROR(-20111, 'Customer email is invalid.');
    END IF;
    SELECT FULL_NAME INTO l_old_name FROM SDMS_CUSTOMERS WHERE CUSTOMER_ID=p_customer_id FOR UPDATE;
    UPDATE SDMS_CUSTOMERS SET FULL_NAME=l_name,PHONE=TRIM(p_phone),EMAIL=LOWER(TRIM(p_email)),
      DATE_OF_BIRTH=TRUNC(p_date_of_birth),STATUS=p_status,UPDATED_AT=SYSTIMESTAMP
    WHERE CUSTOMER_ID=p_customer_id;
    INSERT INTO SDMS_AUDIT_LOG(ACTOR_USER_ID,ACTION_CODE,TABLE_NAME,ROW_KEY,OLD_VALUES,NEW_VALUES)
    VALUES(p_actor_user_id,'UPDATE','SDMS_CUSTOMERS',TO_CHAR(p_customer_id),
      JSON_OBJECT('FULL_NAME' VALUE l_old_name RETURNING CLOB),
      JSON_OBJECT('FULL_NAME' VALUE l_name,'STATUS' VALUE p_status RETURNING CLOB));
  EXCEPTION WHEN NO_DATA_FOUND THEN RAISE_APPLICATION_ERROR(-20113, 'Customer does not exist.');
  END UPDATE_CUSTOMER;

  PROCEDURE REGISTER_MEMBERSHIP(
    p_customer_id IN NUMBER, p_shop_id IN NUMBER,
    p_start_date IN DATE, p_end_date IN DATE,
    p_actor_user_id IN NUMBER, p_membership_id OUT NUMBER
  ) IS
    l_customer_status VARCHAR2(10);
    l_overlap NUMBER;
    l_start DATE := TRUNC(p_start_date);
    l_end DATE := TRUNC(p_end_date);
  BEGIN
    ASSERT_MANAGER_SCOPE(p_actor_user_id,p_shop_id);
    IF p_start_date IS NULL OR (p_end_date IS NOT NULL AND l_end < l_start) THEN
      RAISE_APPLICATION_ERROR(-20120, 'Membership dates are invalid.');
    END IF;
    SELECT STATUS INTO l_customer_status FROM SDMS_CUSTOMERS WHERE CUSTOMER_ID=p_customer_id FOR UPDATE;
    IF l_customer_status <> 'ACTIVE' THEN RAISE_APPLICATION_ERROR(-20121, 'Only an active customer can hold a membership.'); END IF;
    SELECT COUNT(*) INTO l_overlap FROM SDMS_MEMBERSHIPS M
     WHERE M.CUSTOMER_ID=p_customer_id AND M.SHOP_ID=p_shop_id AND M.STATUS='ACTIVE'
       AND M.START_DATE <= NVL(l_end,DATE '9999-12-31')
       AND NVL(M.END_DATE,DATE '9999-12-31') >= l_start;
    IF l_overlap > 0 THEN RAISE_APPLICATION_ERROR(-20122, 'Membership dates overlap an active membership for this customer and shop.'); END IF;
    INSERT INTO SDMS_MEMBERSHIPS(CUSTOMER_ID,SHOP_ID,START_DATE,END_DATE,STATUS)
    VALUES(p_customer_id,p_shop_id,l_start,l_end,'ACTIVE') RETURNING MEMBERSHIP_ID INTO p_membership_id;
    INSERT INTO SDMS_AUDIT_LOG(ACTOR_USER_ID,ACTION_CODE,TABLE_NAME,ROW_KEY,NEW_VALUES)
    VALUES(p_actor_user_id,'INSERT','SDMS_MEMBERSHIPS',TO_CHAR(p_membership_id),
      JSON_OBJECT('CUSTOMER_ID' VALUE p_customer_id,'SHOP_ID' VALUE p_shop_id,
        'START_DATE' VALUE TO_CHAR(l_start,'YYYY-MM-DD'),'END_DATE' VALUE TO_CHAR(l_end,'YYYY-MM-DD') RETURNING CLOB));
  EXCEPTION WHEN NO_DATA_FOUND THEN RAISE_APPLICATION_ERROR(-20123, 'Customer or shop does not exist.');
  END REGISTER_MEMBERSHIP;

  PROCEDURE RENEW_MEMBERSHIP(p_membership_id IN NUMBER,p_new_end_date IN DATE,p_actor_user_id IN NUMBER) IS
    l_customer NUMBER; l_shop NUMBER; l_start DATE; l_end DATE; l_status VARCHAR2(10);
  BEGIN
    SELECT CUSTOMER_ID,SHOP_ID,START_DATE,END_DATE,STATUS
      INTO l_customer,l_shop,l_start,l_end,l_status
      FROM SDMS_MEMBERSHIPS WHERE MEMBERSHIP_ID=p_membership_id FOR UPDATE;
    ASSERT_MANAGER_SCOPE(p_actor_user_id,l_shop);
    IF l_status <> 'ACTIVE' OR p_new_end_date IS NULL OR TRUNC(p_new_end_date) < TRUNC(SYSDATE)
       OR (l_end IS NOT NULL AND TRUNC(p_new_end_date) <= TRUNC(l_end)) THEN
      RAISE_APPLICATION_ERROR(-20130, 'Renewal end date must extend an active membership into the future.');
    END IF;
    UPDATE SDMS_MEMBERSHIPS SET END_DATE=TRUNC(p_new_end_date),UPDATED_AT=SYSTIMESTAMP WHERE MEMBERSHIP_ID=p_membership_id;
    INSERT INTO SDMS_AUDIT_LOG(ACTOR_USER_ID,ACTION_CODE,TABLE_NAME,ROW_KEY,OLD_VALUES,NEW_VALUES)
    VALUES(p_actor_user_id,'UPDATE','SDMS_MEMBERSHIPS',TO_CHAR(p_membership_id),
      JSON_OBJECT('END_DATE' VALUE TO_CHAR(l_end,'YYYY-MM-DD') RETURNING CLOB),
      JSON_OBJECT('END_DATE' VALUE TO_CHAR(TRUNC(p_new_end_date),'YYYY-MM-DD') RETURNING CLOB));
  EXCEPTION WHEN NO_DATA_FOUND THEN RAISE_APPLICATION_ERROR(-20131, 'Membership does not exist.');
  END RENEW_MEMBERSHIP;

  PROCEDURE CHANGE_MEMBERSHIP_STATUS(p_membership_id IN NUMBER,p_status IN VARCHAR2,p_actor_user_id IN NUMBER) IS
    l_shop NUMBER; l_old_status VARCHAR2(10);
  BEGIN
    IF p_status NOT IN ('ACTIVE','INACTIVE','EXPIRED') THEN RAISE_APPLICATION_ERROR(-20140, 'Membership status is invalid.'); END IF;
    SELECT SHOP_ID,STATUS INTO l_shop,l_old_status FROM SDMS_MEMBERSHIPS WHERE MEMBERSHIP_ID=p_membership_id FOR UPDATE;
    ASSERT_MANAGER_SCOPE(p_actor_user_id,l_shop);
    UPDATE SDMS_MEMBERSHIPS SET STATUS=p_status,UPDATED_AT=SYSTIMESTAMP WHERE MEMBERSHIP_ID=p_membership_id;
    INSERT INTO SDMS_AUDIT_LOG(ACTOR_USER_ID,ACTION_CODE,TABLE_NAME,ROW_KEY,OLD_VALUES,NEW_VALUES)
    VALUES(p_actor_user_id,'UPDATE','SDMS_MEMBERSHIPS',TO_CHAR(p_membership_id),
      JSON_OBJECT('STATUS' VALUE l_old_status RETURNING CLOB),JSON_OBJECT('STATUS' VALUE p_status RETURNING CLOB));
  EXCEPTION WHEN NO_DATA_FOUND THEN RAISE_APPLICATION_ERROR(-20141, 'Membership does not exist.');
  END CHANGE_MEMBERSHIP_STATUS;

  PROCEDURE GET_ACTIVE_MEMBERSHIP(
    p_customer_id IN NUMBER,p_shop_id IN NUMBER,p_as_of_date IN DATE,
    p_membership_id OUT NUMBER,p_start_date OUT DATE,p_end_date OUT DATE,
    p_completed_months OUT PLS_INTEGER
  ) IS
    l_count NUMBER;
    l_as_of DATE := TRUNC(NVL(p_as_of_date,SYSDATE));
  BEGIN
    SELECT COUNT(*) INTO l_count FROM SDMS_MEMBERSHIPS
     WHERE CUSTOMER_ID=p_customer_id AND SHOP_ID=p_shop_id AND STATUS='ACTIVE'
       AND START_DATE<=l_as_of AND (END_DATE IS NULL OR END_DATE>=l_as_of);
    IF l_count > 1 THEN RAISE_APPLICATION_ERROR(-20150, 'More than one active membership is applicable.'); END IF;
    IF l_count=0 THEN p_membership_id:=NULL;p_start_date:=NULL;p_end_date:=NULL;p_completed_months:=NULL;RETURN; END IF;
    SELECT MEMBERSHIP_ID,START_DATE,END_DATE INTO p_membership_id,p_start_date,p_end_date
      FROM SDMS_MEMBERSHIPS WHERE CUSTOMER_ID=p_customer_id AND SHOP_ID=p_shop_id
       AND STATUS='ACTIVE' AND START_DATE<=l_as_of AND (END_DATE IS NULL OR END_DATE>=l_as_of);
    p_completed_months:=FN_COMPLETED_MEMBERSHIP_MONTHS(p_start_date,l_as_of);
  END GET_ACTIVE_MEMBERSHIP;
END PKG_SDMS_MEMBERSHIP;
/
