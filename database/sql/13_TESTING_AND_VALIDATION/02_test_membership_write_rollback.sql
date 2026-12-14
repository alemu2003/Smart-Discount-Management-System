-- Isolated test schema only. The outer ROLLBACK removes customer, membership, and audit rows.
-- Sequence values are non-transactional and may advance. Never run as a production sale test.
SET SERVEROUTPUT ON
DECLARE
  l_actor NUMBER;l_shop NUMBER;l_customer NUMBER;l_membership NUMBER;
  l_active NUMBER;
BEGIN
  SAVEPOINT sdms_membership_test;
  SELECT MIN(U.USER_ID) INTO l_actor FROM SDMS_USERS U JOIN SDMS_ROLES R ON R.ROLE_ID=U.ROLE_ID
   WHERE U.STATUS='ACTIVE' AND R.ROLE_CODE='CENTRAL_ADMIN';
  SELECT MIN(SHOP_ID) INTO l_shop FROM SDMS_SHOPS WHERE STATUS='ACTIVE';
  IF l_actor IS NULL OR l_shop IS NULL THEN RAISE_APPLICATION_ERROR(-20982,'Test actor or shop is unavailable.'); END IF;
  PKG_SDMS_MEMBERSHIP.REGISTER_CUSTOMER('SDMS ROLLBACK TEST '||RAWTOHEX(SYS_GUID()),NULL,NULL,NULL,l_actor,l_customer);
  PKG_SDMS_MEMBERSHIP.REGISTER_MEMBERSHIP(l_customer,l_shop,TRUNC(SYSDATE),NULL,l_actor,l_membership);
  l_active:=FN_IS_MEMBERSHIP_ACTIVE(l_customer,l_shop,TRUNC(SYSDATE));
  IF l_active<>1 THEN RAISE_APPLICATION_ERROR(-20983,'New test membership is not active.'); END IF;
  ROLLBACK TO sdms_membership_test;
  DBMS_OUTPUT.PUT_LINE('PASS customer and membership procedures; test rows rolled back.');
END;
/
