-- Depends on PKG_SDMS_DISCOUNT; compile after its package specification and body.
CREATE OR REPLACE FUNCTION FN_GET_MEMBERSHIP_DISCOUNT (
  p_shop_id IN NUMBER, p_completed_months IN PLS_INTEGER,
  p_as_of_date IN DATE DEFAULT TRUNC(SYSDATE)
) RETURN NUMBER
IS
  l_rate NUMBER;l_rule_id NUMBER;l_rule_set_id NUMBER;
BEGIN
  PKG_SDMS_DISCOUNT.GET_MEMBERSHIP_RATE(p_shop_id,p_completed_months,p_as_of_date,l_rate,l_rule_id,l_rule_set_id);
  RETURN l_rate;
END FN_GET_MEMBERSHIP_DISCOUNT;
/
