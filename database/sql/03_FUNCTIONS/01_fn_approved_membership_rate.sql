CREATE OR REPLACE FUNCTION FN_APPROVED_MEMBERSHIP_RATE (
  p_completed_months IN PLS_INTEGER
) RETURN NUMBER DETERMINISTIC
IS
BEGIN
  IF p_completed_months IS NULL OR p_completed_months < 0 THEN
    RAISE_APPLICATION_ERROR(-20006, 'Completed membership months must be zero or greater.');
  ELSIF p_completed_months <= 5 THEN
    RETURN 0;
  ELSIF p_completed_months <= 11 THEN
    RETURN 1;
  ELSIF p_completed_months <= 23 THEN
    RETURN 2;
  ELSIF p_completed_months <= 35 THEN
    RETURN 3;
  ELSE
    RETURN 4;
  END IF;
END FN_APPROVED_MEMBERSHIP_RATE;
/
