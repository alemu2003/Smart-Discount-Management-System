CREATE OR REPLACE FUNCTION FN_COMPLETED_MEMBERSHIP_MONTHS (
  p_start_date IN DATE,
  p_as_of_date IN DATE DEFAULT TRUNC(SYSDATE)
) RETURN PLS_INTEGER
IS
  l_start DATE := TRUNC(p_start_date);
  l_as_of DATE := TRUNC(NVL(p_as_of_date, SYSDATE));
  l_months PLS_INTEGER;
BEGIN
  IF p_start_date IS NULL THEN
    RETURN NULL;
  END IF;
  IF l_start > l_as_of THEN
    RETURN 0;
  END IF;

  l_months := (EXTRACT(YEAR FROM l_as_of) - EXTRACT(YEAR FROM l_start)) * 12
              + EXTRACT(MONTH FROM l_as_of) - EXTRACT(MONTH FROM l_start);
  IF ADD_MONTHS(l_start, l_months) > l_as_of THEN
    l_months := l_months - 1;
  END IF;
  RETURN GREATEST(l_months, 0);
EXCEPTION
  WHEN VALUE_ERROR THEN
    RAISE_APPLICATION_ERROR(-20001, 'Invalid membership date input.');
END FN_COMPLETED_MEMBERSHIP_MONTHS;
/
