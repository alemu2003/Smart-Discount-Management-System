CREATE OR REPLACE PACKAGE PKG_SDMS_SALES AS
  PROCEDURE PROCESS_SALE(
    p_shop_id IN NUMBER, p_actor_user_id IN NUMBER,
    p_client_transaction_id IN VARCHAR2, p_request_hash IN CHAR,
    p_customer_id IN NUMBER, p_payment_method IN VARCHAR2,
    p_amount_received IN NUMBER, p_items_json IN CLOB,
    p_sale_id OUT NUMBER, p_receipt_number OUT VARCHAR2,
    p_subtotal OUT NUMBER, p_discount_amount OUT NUMBER,
    p_total_amount OUT NUMBER, p_change_amount OUT NUMBER,
    p_currency_code OUT CHAR, p_discount_percent OUT NUMBER,
    p_membership_months OUT PLS_INTEGER
  );
END PKG_SDMS_SALES;
/
