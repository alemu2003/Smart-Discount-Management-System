-- Read-only explicit cursor: sales totals for active customers (no PII).
SET SERVEROUTPUT ON
DECLARE
  CURSOR c_customer_sales IS
    SELECT c.customer_id, COUNT(s.sale_id) sale_count, NVL(SUM(s.final_total),0) sales_total
    FROM app_customers c LEFT JOIN app_sales s ON s.customer_id=c.customer_id
    WHERE c.status='ACTIVE' GROUP BY c.customer_id ORDER BY c.customer_id;
BEGIN
  FOR r IN c_customer_sales LOOP
    DBMS_OUTPUT.PUT_LINE('Customer ID='||r.customer_id||'; sales='||r.sale_count||'; total='||TO_CHAR(r.sales_total));
  END LOOP;
END;
/
