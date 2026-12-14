CREATE OR REPLACE PACKAGE PKG_SDMS_DISCOUNT AS
  PROCEDURE VALIDATE_SET(p_rule_set_id IN NUMBER);
  PROCEDURE CREATE_SET(
    p_rule_type IN VARCHAR2, p_shop_id IN NUMBER,
    p_effective_from IN DATE, p_effective_to IN DATE,
    p_rules_json IN CLOB, p_exclusions_json IN CLOB,
    p_actor_user_id IN NUMBER, p_rule_set_id OUT NUMBER
  );
  PROCEDURE CLOSE_SET(
    p_rule_set_id IN NUMBER, p_effective_to IN DATE, p_actor_user_id IN NUMBER
  );
  PROCEDURE DEACTIVATE_SET(p_rule_set_id IN NUMBER, p_actor_user_id IN NUMBER);
  PROCEDURE GET_MEMBERSHIP_RATE(
    p_shop_id IN NUMBER, p_completed_months IN PLS_INTEGER,
    p_as_of_date IN DATE, p_rate OUT NUMBER,
    p_rule_id OUT NUMBER, p_rule_set_id OUT NUMBER
  );
END PKG_SDMS_DISCOUNT;
/
