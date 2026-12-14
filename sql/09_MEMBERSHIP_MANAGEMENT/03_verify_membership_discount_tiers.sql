-- Read-only membership rule-set and tier audit.
SELECT rs.rule_set_id, rs.shop_id, rs.rule_type, rs.status,
       r.sequence_no, r.min_months, r.max_months, r.discount_percent
FROM app_discount_rule_sets rs JOIN app_discount_rules r ON r.rule_set_id=rs.rule_set_id
WHERE rs.rule_type='MEMBERSHIP'
ORDER BY rs.shop_id NULLS FIRST, r.sequence_no;
