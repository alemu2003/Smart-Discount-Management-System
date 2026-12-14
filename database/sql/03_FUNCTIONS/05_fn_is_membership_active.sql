-- Depends on SDMS_MEMBERSHIPS; compile after the operational table migration.
CREATE OR REPLACE FUNCTION FN_IS_MEMBERSHIP_ACTIVE (
  p_customer_id IN NUMBER, p_shop_id IN NUMBER, p_as_of_date IN DATE DEFAULT TRUNC(SYSDATE)
) RETURN NUMBER
IS
  l_count NUMBER;
BEGIN
  IF p_customer_id IS NULL OR p_shop_id IS NULL THEN RETURN 0; END IF;
  SELECT COUNT(*) INTO l_count FROM SDMS_MEMBERSHIPS
   WHERE CUSTOMER_ID=p_customer_id AND SHOP_ID=p_shop_id AND STATUS='ACTIVE'
     AND START_DATE<=TRUNC(NVL(p_as_of_date,SYSDATE))
     AND (END_DATE IS NULL OR END_DATE>=TRUNC(NVL(p_as_of_date,SYSDATE)));
  IF l_count>1 THEN RAISE_APPLICATION_ERROR(-20007,'More than one active membership applies to this customer and shop.'); END IF;
  RETURN CASE WHEN l_count=1 THEN 1 ELSE 0 END;
END FN_IS_MEMBERSHIP_ACTIVE;
/
