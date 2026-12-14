CREATE OR REPLACE FUNCTION FN_CALCULATE_FINAL_TOTAL (
  p_subtotal IN NUMBER,
  p_discount_amount IN NUMBER
) RETURN NUMBER DETERMINISTIC
IS
BEGIN
  IF p_subtotal IS NULL OR p_subtotal < 0 THEN
    RAISE_APPLICATION_ERROR(-20004, 'Subtotal must be zero or greater.');
  END IF;
  IF p_discount_amount IS NULL OR p_discount_amount < 0 OR p_discount_amount > p_subtotal THEN
    RAISE_APPLICATION_ERROR(-20005, 'Discount must be between zero and the subtotal.');
  END IF;
  RETURN ROUND(p_subtotal - p_discount_amount, 2);
END FN_CALCULATE_FINAL_TOTAL;
/
