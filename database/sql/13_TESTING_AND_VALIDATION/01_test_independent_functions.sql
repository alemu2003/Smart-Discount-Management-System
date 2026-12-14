SET SERVEROUTPUT ON
DECLARE
  PROCEDURE assert_equal(p_label VARCHAR2, p_actual NUMBER, p_expected NUMBER) IS
  BEGIN
    IF p_actual IS NULL OR p_actual <> p_expected THEN
      RAISE_APPLICATION_ERROR(-20990, p_label || ': expected ' || p_expected || ', got ' || NVL(TO_CHAR(p_actual), 'NULL'));
    END IF;
    DBMS_OUTPUT.PUT_LINE('PASS ' || p_label || ' = ' || p_expected);
  END;
BEGIN
  assert_equal('month-end clamp Jan 31 to Feb 28', FN_COMPLETED_MEMBERSHIP_MONTHS(DATE '2023-01-31', DATE '2023-02-28'), 1);
  assert_equal('month-end clamp Jan 30 to Feb 27', FN_COMPLETED_MEMBERSHIP_MONTHS(DATE '2024-01-30', DATE '2024-02-27'), 0);
  assert_equal('month-end clamp Jan 30 to Feb 29', FN_COMPLETED_MEMBERSHIP_MONTHS(DATE '2024-01-30', DATE '2024-02-29'), 1);
  assert_equal('future membership start', FN_COMPLETED_MEMBERSHIP_MONTHS(DATE '2024-03-01', DATE '2024-02-29'), 0);
  assert_equal('leap year anniversary', FN_COMPLETED_MEMBERSHIP_MONTHS(DATE '2024-02-29', DATE '2025-02-27'), 11);
  assert_equal('tier 0-5 lower boundary', FN_APPROVED_MEMBERSHIP_RATE(0), 0);
  assert_equal('tier 0-5 upper boundary', FN_APPROVED_MEMBERSHIP_RATE(5), 0);
  assert_equal('tier 6-11 lower boundary', FN_APPROVED_MEMBERSHIP_RATE(6), 1);
  assert_equal('tier 6-11 upper boundary', FN_APPROVED_MEMBERSHIP_RATE(11), 1);
  assert_equal('tier 12-23 lower boundary', FN_APPROVED_MEMBERSHIP_RATE(12), 2);
  assert_equal('tier 12-23 upper boundary', FN_APPROVED_MEMBERSHIP_RATE(23), 2);
  assert_equal('tier 24-35 lower boundary', FN_APPROVED_MEMBERSHIP_RATE(24), 3);
  assert_equal('tier 24-35 upper boundary', FN_APPROVED_MEMBERSHIP_RATE(35), 3);
  assert_equal('tier 36+ boundary', FN_APPROVED_MEMBERSHIP_RATE(36), 4);
  assert_equal('tier 36+ open range', FN_APPROVED_MEMBERSHIP_RATE(600), 4);
  assert_equal('discount rounding', FN_CALCULATE_DISCOUNT_AMOUNT(123.45, 4), 4.94);
  assert_equal('final total', FN_CALCULATE_FINAL_TOTAL(123.45, 4.94), 118.51);
  BEGIN
    DECLARE l_value NUMBER; BEGIN l_value := FN_CALCULATE_DISCOUNT_AMOUNT(10, 101); END;
    RAISE_APPLICATION_ERROR(-20991, 'Out-of-range discount unexpectedly accepted.');
  EXCEPTION WHEN OTHERS THEN
    IF SQLCODE = -20991 THEN RAISE; END IF;
    DBMS_OUTPUT.PUT_LINE('PASS out-of-range discount rejected');
  END;
END;
/
