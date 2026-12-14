-- READ-ONLY membership-tier smoke test. Requires installed operational tables/packages.
SET SERVEROUTPUT ON
DECLARE
  l_shop_id NUMBER;
  l_rate NUMBER;
  l_rule_id NUMBER;
  l_set_id NUMBER;
  TYPE t_months IS TABLE OF PLS_INTEGER;
  TYPE t_rates IS TABLE OF NUMBER;
  l_months t_months := t_months(0,5,6,11,12,23,24,35,36,600,1200);
  l_rates t_rates := t_rates(0,0,1,1,2,2,3,3,4,4,4);
BEGIN
  SELECT MIN(SHOP_ID) INTO l_shop_id FROM SDMS_SHOPS WHERE STATUS='ACTIVE';
  IF l_shop_id IS NULL THEN RAISE_APPLICATION_ERROR(-20980,'No active shop is available for the read-only package test.'); END IF;
  FOR i IN 1..l_months.COUNT LOOP
    PKG_SDMS_DISCOUNT.GET_MEMBERSHIP_RATE(l_shop_id,l_months(i),TRUNC(SYSDATE),l_rate,l_rule_id,l_set_id);
    IF l_rate<>l_rates(i) THEN
      RAISE_APPLICATION_ERROR(-20981,'Membership package returned an unexpected rate for month '||l_months(i));
    END IF;
    DBMS_OUTPUT.PUT_LINE('PASS '||l_months(i)||' completed months => '||l_rate||'%');
  END LOOP;
END;
/
