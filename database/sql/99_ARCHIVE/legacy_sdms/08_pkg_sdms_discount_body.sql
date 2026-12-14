CREATE OR REPLACE PACKAGE BODY PKG_SDMS_DISCOUNT AS
  CURSOR c_rules(p_set_id NUMBER) IS
    SELECT RULE_SEQUENCE,MIN_MONTHS,MAX_MONTHS,DISCOUNT_PERCENT
      FROM SDMS_DISCOUNT_RULES WHERE RULE_SET_ID=p_set_id ORDER BY RULE_SEQUENCE;

  PROCEDURE ASSERT_ADMIN_OR_MANAGER(p_actor_user_id NUMBER,p_shop_id NUMBER DEFAULT NULL) IS
    l_role VARCHAR2(30);l_actor_shop NUMBER;l_status VARCHAR2(10);
  BEGIN
    SELECT R.ROLE_CODE,U.SHOP_ID,U.STATUS INTO l_role,l_actor_shop,l_status
      FROM SDMS_USERS U JOIN SDMS_ROLES R ON R.ROLE_ID=U.ROLE_ID WHERE U.USER_ID=p_actor_user_id;
    IF l_status<>'ACTIVE' OR l_role NOT IN ('CENTRAL_ADMIN','SHOP_MANAGER') THEN
      RAISE_APPLICATION_ERROR(-20201,'Actor is not authorized to manage discount sets.');
    END IF;
    IF l_role='SHOP_MANAGER' AND p_shop_id IS NULL THEN
      RAISE_APPLICATION_ERROR(-20206,'Shop Manager cannot publish a global discount set.');
    END IF;
    IF p_shop_id IS NOT NULL AND l_role='SHOP_MANAGER' AND l_actor_shop<>p_shop_id THEN
      RAISE_APPLICATION_ERROR(-20202,'Shop Manager cannot manage discounts for another shop.');
    END IF;
  EXCEPTION WHEN NO_DATA_FOUND THEN RAISE_APPLICATION_ERROR(-20203,'Discount actor does not exist.');
  END ASSERT_ADMIN_OR_MANAGER;

  PROCEDURE LOCK_PUBLICATION(p_shop_id NUMBER) IS
    l_lock CLOB; l_status VARCHAR2(10);
  BEGIN
    SELECT SETTING_VALUE INTO l_lock FROM SDMS_SYSTEM_SETTINGS
     WHERE SETTING_KEY='DISCOUNT_GLOBAL_LOCK' FOR UPDATE;
    IF p_shop_id IS NOT NULL THEN
      SELECT STATUS INTO l_status FROM SDMS_SHOPS WHERE SHOP_ID=p_shop_id FOR UPDATE;
      IF l_status<>'ACTIVE' THEN RAISE_APPLICATION_ERROR(-20204,'Discount shop must be active.'); END IF;
    END IF;
  EXCEPTION WHEN NO_DATA_FOUND THEN RAISE_APPLICATION_ERROR(-20205,'Discount publication lock or shop is missing.');
  END LOCK_PUBLICATION;

  PROCEDURE VALIDATE_SET(p_rule_set_id IN NUMBER) IS
    l_type VARCHAR2(12);l_status VARCHAR2(10);l_count NUMBER; l_index PLS_INTEGER:=0;
    l_expected_min PLS_INTEGER; l_expected_max PLS_INTEGER; l_expected_rate NUMBER;
  BEGIN
    SELECT RULE_TYPE,STATUS INTO l_type,l_status FROM SDMS_DISCOUNT_RULE_SETS WHERE RULE_SET_ID=p_rule_set_id;
    IF l_type='MEMBERSHIP' THEN
      SELECT COUNT(*) INTO l_count FROM SDMS_DISCOUNT_RULES WHERE RULE_SET_ID=p_rule_set_id;
      IF l_count<>5 THEN RAISE_APPLICATION_ERROR(-20210,'Membership set must contain exactly five approved tiers.'); END IF;
      FOR r IN c_rules(p_rule_set_id) LOOP
        l_index:=l_index+1;
        CASE l_index
          WHEN 1 THEN l_expected_min:=0;l_expected_max:=5;l_expected_rate:=0;
          WHEN 2 THEN l_expected_min:=6;l_expected_max:=11;l_expected_rate:=1;
          WHEN 3 THEN l_expected_min:=12;l_expected_max:=23;l_expected_rate:=2;
          WHEN 4 THEN l_expected_min:=24;l_expected_max:=35;l_expected_rate:=3;
          WHEN 5 THEN l_expected_min:=36;l_expected_max:=999;l_expected_rate:=4;
        END CASE;
        IF r.RULE_SEQUENCE<>l_index OR r.MIN_MONTHS<>l_expected_min OR r.MAX_MONTHS<>l_expected_max OR r.DISCOUNT_PERCENT<>l_expected_rate THEN
          RAISE_APPLICATION_ERROR(-20211,'Membership set tiers do not match the approved five-tier policy.');
        END IF;
      END LOOP;
    ELSE
      SELECT COUNT(*) INTO l_count FROM SDMS_DISCOUNT_RULES WHERE RULE_SET_ID=p_rule_set_id AND RULE_TYPE='SALE';
      IF l_count<>1 THEN RAISE_APPLICATION_ERROR(-20212,'Sale rule set must contain exactly one rate.'); END IF;
    END IF;
  EXCEPTION WHEN NO_DATA_FOUND THEN RAISE_APPLICATION_ERROR(-20213,'Discount rule set does not exist.');
  END VALIDATE_SET;

  PROCEDURE CREATE_SET(
    p_rule_type IN VARCHAR2,p_shop_id IN NUMBER,p_effective_from IN DATE,p_effective_to IN DATE,
    p_rules_json IN CLOB,p_exclusions_json IN CLOB,p_actor_user_id IN NUMBER,p_rule_set_id OUT NUMBER
  ) IS
    l_overlaps NUMBER; l_creator_role VARCHAR2(30); l_scope NUMBER;
    l_expected_exclusions NUMBER;l_inserted_exclusions NUMBER;
  BEGIN
    SAVEPOINT sdms_discount_create;
    IF p_rule_type IS NULL OR p_rule_type<>'MEMBERSHIP' OR p_rules_json IS NULL
       OR (p_effective_from IS NOT NULL AND p_effective_to IS NOT NULL AND TRUNC(p_effective_to)<TRUNC(p_effective_from)) THEN
      RAISE_APPLICATION_ERROR(-20220,'Only complete membership rule sets are supported; type, rules, or dates are invalid.');
    END IF;
    ASSERT_ADMIN_OR_MANAGER(p_actor_user_id,p_shop_id);
    LOCK_PUBLICATION(p_shop_id);
    SELECT COUNT(*) INTO l_overlaps FROM SDMS_DISCOUNT_RULE_SETS S
     WHERE S.RULE_TYPE=p_rule_type AND NVL(S.SHOP_ID,-1)=NVL(p_shop_id,-1) AND S.STATUS='ACTIVE'
       AND (p_effective_to IS NULL OR S.EFFECTIVE_FROM IS NULL OR TRUNC(S.EFFECTIVE_FROM)<=TRUNC(p_effective_to))
       AND (S.EFFECTIVE_TO IS NULL OR p_effective_from IS NULL OR TRUNC(S.EFFECTIVE_TO)>=TRUNC(p_effective_from));
    IF l_overlaps>0 THEN RAISE_APPLICATION_ERROR(-20221,'An active rule set overlaps this scope and date range.'); END IF;
    INSERT INTO SDMS_DISCOUNT_RULE_SETS(RULE_TYPE,SHOP_ID,EFFECTIVE_FROM,EFFECTIVE_TO,STATUS,CREATED_BY,ACTIVATED_AT)
    VALUES(p_rule_type,p_shop_id,TRUNC(p_effective_from),TRUNC(p_effective_to),'ACTIVE',p_actor_user_id,SYSTIMESTAMP)
    RETURNING RULE_SET_ID INTO p_rule_set_id;
    INSERT INTO SDMS_DISCOUNT_RULES(RULE_TYPE,RULE_SET_ID,RULE_SEQUENCE,MIN_MONTHS,MAX_MONTHS,DISCOUNT_PERCENT)
    SELECT p_rule_type,p_rule_set_id,J.RULE_SEQUENCE,J.MIN_MONTHS,J.MAX_MONTHS,J.DISCOUNT_PERCENT
      FROM JSON_TABLE(p_rules_json,'$[*]' COLUMNS(
        RULE_SEQUENCE NUMBER PATH '$.sequence' ERROR ON ERROR,
        MIN_MONTHS NUMBER PATH '$.minMonths' NULL ON EMPTY,
        MAX_MONTHS NUMBER PATH '$.maxMonths' NULL ON EMPTY,
        DISCOUNT_PERCENT NUMBER PATH '$.discountPercent' ERROR ON ERROR)) J;
    IF p_exclusions_json IS NOT NULL THEN
      SELECT COUNT(*) INTO l_expected_exclusions FROM JSON_TABLE(p_exclusions_json,'$[*]' COLUMNS(
        RULE_SEQUENCE NUMBER PATH '$.ruleSequence' ERROR ON ERROR,
        CATALOG_PRODUCT_ID NUMBER PATH '$.catalogProductId' ERROR ON ERROR));
      INSERT INTO SDMS_DISCOUNT_RULE_EXCLUSIONS(RULE_ID,CATALOG_PRODUCT_ID)
      SELECT R.RULE_ID,J.CATALOG_PRODUCT_ID
        FROM JSON_TABLE(p_exclusions_json,'$[*]' COLUMNS(
          RULE_SEQUENCE NUMBER PATH '$.ruleSequence' ERROR ON ERROR,
          CATALOG_PRODUCT_ID NUMBER PATH '$.catalogProductId' ERROR ON ERROR)) J
        JOIN SDMS_DISCOUNT_RULES R ON R.RULE_SET_ID=p_rule_set_id AND R.RULE_SEQUENCE=J.RULE_SEQUENCE;
      l_inserted_exclusions:=SQL%ROWCOUNT;
      IF l_inserted_exclusions<>l_expected_exclusions THEN
        RAISE_APPLICATION_ERROR(-20223,'One or more exclusions reference a missing rule tier.');
      END IF;
      IF p_shop_id IS NOT NULL THEN
        SELECT COUNT(*) INTO l_overlaps FROM SDMS_DISCOUNT_RULE_EXCLUSIONS E
          JOIN SDMS_PRODUCT_CATALOG P ON P.CATALOG_PRODUCT_ID=E.CATALOG_PRODUCT_ID
          JOIN SDMS_DISCOUNT_RULES R ON R.RULE_ID=E.RULE_ID
         WHERE R.RULE_SET_ID=p_rule_set_id AND P.SHOP_ID<>p_shop_id;
        IF l_overlaps>0 THEN RAISE_APPLICATION_ERROR(-20222,'A shop override cannot exclude a product from another shop.'); END IF;
      END IF;
    END IF;
    VALIDATE_SET(p_rule_set_id);
    INSERT INTO SDMS_AUDIT_LOG(ACTOR_USER_ID,ACTION_CODE,TABLE_NAME,ROW_KEY,NEW_VALUES)
    VALUES(p_actor_user_id,'INSERT','SDMS_DISCOUNT_RULE_SETS',TO_CHAR(p_rule_set_id),
      JSON_OBJECT('RULE_TYPE' VALUE p_rule_type,'SHOP_ID' VALUE p_shop_id,'STATUS' VALUE 'ACTIVE' RETURNING CLOB));
  EXCEPTION WHEN OTHERS THEN ROLLBACK TO sdms_discount_create; RAISE;
  END CREATE_SET;

  PROCEDURE CLOSE_SET(p_rule_set_id IN NUMBER,p_effective_to IN DATE,p_actor_user_id IN NUMBER) IS
    l_shop NUMBER;l_type VARCHAR2(12);l_from DATE;l_old_to DATE;l_status VARCHAR2(10);
  BEGIN
    SAVEPOINT sdms_discount_close;
    SELECT SHOP_ID INTO l_shop FROM SDMS_DISCOUNT_RULE_SETS WHERE RULE_SET_ID=p_rule_set_id;
    ASSERT_ADMIN_OR_MANAGER(p_actor_user_id,l_shop);
    LOCK_PUBLICATION(l_shop);
    SELECT SHOP_ID,RULE_TYPE,EFFECTIVE_FROM,EFFECTIVE_TO,STATUS
      INTO l_shop,l_type,l_from,l_old_to,l_status FROM SDMS_DISCOUNT_RULE_SETS WHERE RULE_SET_ID=p_rule_set_id FOR UPDATE;
    IF l_status<>'ACTIVE' OR p_effective_to IS NULL OR (l_from IS NOT NULL AND TRUNC(p_effective_to)<TRUNC(l_from))
       OR (l_old_to IS NOT NULL AND TRUNC(p_effective_to)>TRUNC(l_old_to)) THEN
      RAISE_APPLICATION_ERROR(-20230,'New rule-set end date is invalid.');
    END IF;
    UPDATE SDMS_DISCOUNT_RULE_SETS SET EFFECTIVE_TO=TRUNC(p_effective_to) WHERE RULE_SET_ID=p_rule_set_id;
    INSERT INTO SDMS_AUDIT_LOG(ACTOR_USER_ID,ACTION_CODE,TABLE_NAME,ROW_KEY,NEW_VALUES)
    VALUES(p_actor_user_id,'UPDATE','SDMS_DISCOUNT_RULE_SETS',TO_CHAR(p_rule_set_id),
      JSON_OBJECT('EFFECTIVE_TO' VALUE TO_CHAR(TRUNC(p_effective_to),'YYYY-MM-DD') RETURNING CLOB));
  EXCEPTION WHEN NO_DATA_FOUND THEN RAISE_APPLICATION_ERROR(-20231,'Discount set does not exist.');
    WHEN OTHERS THEN ROLLBACK TO sdms_discount_close; RAISE;
  END CLOSE_SET;

  PROCEDURE DEACTIVATE_SET(p_rule_set_id IN NUMBER,p_actor_user_id IN NUMBER) IS
    l_shop NUMBER;
  BEGIN
    SAVEPOINT sdms_discount_deactivate;
    SELECT SHOP_ID INTO l_shop FROM SDMS_DISCOUNT_RULE_SETS WHERE RULE_SET_ID=p_rule_set_id;
    ASSERT_ADMIN_OR_MANAGER(p_actor_user_id,l_shop);
    LOCK_PUBLICATION(l_shop);
    SELECT SHOP_ID INTO l_shop FROM SDMS_DISCOUNT_RULE_SETS WHERE RULE_SET_ID=p_rule_set_id FOR UPDATE;
    UPDATE SDMS_DISCOUNT_RULE_SETS SET STATUS='INACTIVE' WHERE RULE_SET_ID=p_rule_set_id;
    INSERT INTO SDMS_AUDIT_LOG(ACTOR_USER_ID,ACTION_CODE,TABLE_NAME,ROW_KEY,NEW_VALUES)
    VALUES(p_actor_user_id,'UPDATE','SDMS_DISCOUNT_RULE_SETS',TO_CHAR(p_rule_set_id),JSON_OBJECT('STATUS' VALUE 'INACTIVE' RETURNING CLOB));
  EXCEPTION WHEN NO_DATA_FOUND THEN RAISE_APPLICATION_ERROR(-20232,'Discount set does not exist.');
    WHEN OTHERS THEN ROLLBACK TO sdms_discount_deactivate; RAISE;
  END DEACTIVATE_SET;

  PROCEDURE GET_MEMBERSHIP_RATE(
    p_shop_id IN NUMBER,p_completed_months IN PLS_INTEGER,p_as_of_date IN DATE,
    p_rate OUT NUMBER,p_rule_id OUT NUMBER,p_rule_set_id OUT NUMBER
  ) IS
    l_date DATE:=TRUNC(NVL(p_as_of_date,SYSDATE));l_count NUMBER;l_scope NUMBER;
  BEGIN
    IF p_completed_months IS NULL OR p_completed_months<0 THEN RAISE_APPLICATION_ERROR(-20240,'Membership duration is invalid.'); END IF;
    SELECT COUNT(*),MAX(RULE_SET_ID) INTO l_count,p_rule_set_id FROM SDMS_DISCOUNT_RULE_SETS
     WHERE RULE_TYPE='MEMBERSHIP' AND SHOP_ID=p_shop_id AND STATUS='ACTIVE'
       AND (EFFECTIVE_FROM IS NULL OR TRUNC(EFFECTIVE_FROM)<=l_date)
       AND (EFFECTIVE_TO IS NULL OR TRUNC(EFFECTIVE_TO)>=l_date);
    IF l_count>1 THEN RAISE_APPLICATION_ERROR(-20241,'Overlapping active shop membership sets exist.'); END IF;
    IF l_count=0 THEN
      SELECT COUNT(*),MAX(RULE_SET_ID) INTO l_count,p_rule_set_id FROM SDMS_DISCOUNT_RULE_SETS
       WHERE RULE_TYPE='MEMBERSHIP' AND SHOP_ID IS NULL AND STATUS='ACTIVE'
         AND (EFFECTIVE_FROM IS NULL OR TRUNC(EFFECTIVE_FROM)<=l_date)
         AND (EFFECTIVE_TO IS NULL OR TRUNC(EFFECTIVE_TO)>=l_date);
      IF l_count<>1 THEN RAISE_APPLICATION_ERROR(-20242,'No unique active global membership set applies.'); END IF;
    END IF;
    VALIDATE_SET(p_rule_set_id);
    SELECT RULE_ID,DISCOUNT_PERCENT INTO p_rule_id,p_rate FROM SDMS_DISCOUNT_RULES
     WHERE RULE_SET_ID=p_rule_set_id AND RULE_TYPE='MEMBERSHIP'
       AND p_completed_months>=MIN_MONTHS
       AND (p_completed_months<=MAX_MONTHS OR (RULE_SEQUENCE=5 AND MIN_MONTHS=36 AND MAX_MONTHS=999));
  EXCEPTION WHEN NO_DATA_FOUND THEN RAISE_APPLICATION_ERROR(-20243,'No membership tier covers the completed-month value.');
  END GET_MEMBERSHIP_RATE;
END PKG_SDMS_DISCOUNT;
/
