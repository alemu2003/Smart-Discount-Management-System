CREATE OR REPLACE PACKAGE PKG_SDMS_MEMBERSHIP AS
  PROCEDURE REGISTER_CUSTOMER(
    p_full_name IN VARCHAR2, p_phone IN VARCHAR2, p_email IN VARCHAR2,
    p_date_of_birth IN DATE, p_actor_user_id IN NUMBER, p_customer_id OUT NUMBER
  );
  PROCEDURE UPDATE_CUSTOMER(
    p_customer_id IN NUMBER, p_full_name IN VARCHAR2, p_phone IN VARCHAR2,
    p_email IN VARCHAR2, p_date_of_birth IN DATE, p_status IN VARCHAR2,
    p_actor_user_id IN NUMBER
  );
  PROCEDURE REGISTER_MEMBERSHIP(
    p_customer_id IN NUMBER, p_shop_id IN NUMBER,
    p_start_date IN DATE, p_end_date IN DATE,
    p_actor_user_id IN NUMBER, p_membership_id OUT NUMBER
  );
  PROCEDURE RENEW_MEMBERSHIP(
    p_membership_id IN NUMBER, p_new_end_date IN DATE,
    p_actor_user_id IN NUMBER
  );
  PROCEDURE CHANGE_MEMBERSHIP_STATUS(
    p_membership_id IN NUMBER, p_status IN VARCHAR2,
    p_actor_user_id IN NUMBER
  );
  PROCEDURE GET_ACTIVE_MEMBERSHIP(
    p_customer_id IN NUMBER, p_shop_id IN NUMBER, p_as_of_date IN DATE,
    p_membership_id OUT NUMBER, p_start_date OUT DATE, p_end_date OUT DATE,
    p_completed_months OUT PLS_INTEGER
  );
END PKG_SDMS_MEMBERSHIP;
/
