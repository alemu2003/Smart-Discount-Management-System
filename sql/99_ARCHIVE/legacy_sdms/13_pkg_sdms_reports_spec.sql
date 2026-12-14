CREATE OR REPLACE PACKAGE PKG_SDMS_REPORTS AS
  PROCEDURE GET_SALES_SUMMARY(
    p_actor_user_id IN NUMBER, p_shop_id IN NUMBER,
    p_start_date IN DATE, p_end_date IN DATE,
    p_rows OUT SYS_REFCURSOR
  );
  PROCEDURE GET_SALES_RECEIPTS(
    p_actor_user_id IN NUMBER, p_shop_id IN NUMBER,
    p_start_date IN DATE, p_end_date IN DATE,
    p_rows OUT SYS_REFCURSOR
  );
  PROCEDURE GET_PRODUCT_PERFORMANCE(
    p_actor_user_id IN NUMBER, p_shop_id IN NUMBER,
    p_start_date IN DATE, p_end_date IN DATE,
    p_rows OUT SYS_REFCURSOR
  );
  PROCEDURE GET_MEMBERSHIP_ACTIVITY(
    p_actor_user_id IN NUMBER, p_shop_id IN NUMBER,
    p_start_date IN DATE, p_end_date IN DATE,
    p_rows OUT SYS_REFCURSOR
  );
END PKG_SDMS_REPORTS;
/
