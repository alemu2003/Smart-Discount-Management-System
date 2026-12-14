CREATE OR REPLACE FUNCTION FN_CALCULATE_DISCOUNT_AMOUNT (
  p_eligible_subtotal IN NUMBER,
  p_discount_percent IN NUMBER
) RETURN NUMBER DETERMINISTIC
IS
BEGIN
  IF p_eligible_subtotal IS NULL OR p_eligible_subtotal < 0 THEN
    RAISE_APPLICATION_ERROR(-20002, 'Eligible subtotal must be zero or greater.');
  END IF;
  IF p_discount_percent IS NULL OR p_discount_percent < 0 OR p_discount_percent > 100 THEN
    RAISE_APPLICATION_ERROR(-20003, 'Discount percent must be between 0 and 100.');
  END IF;
  RETURN ROUND(p_eligible_subtotal * p_discount_percent / 100, 2);
END FN_CALCULATE_DISCOUNT_AMOUNT;
/
