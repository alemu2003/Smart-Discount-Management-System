-- Read-only active membership rule-set coverage by shop.
SELECT s.rule_set_id,s.shop_id,s.rule_type,s.status,s.effective_from,s.effective_to,
       COUNT(r.rule_id) rule_count,COUNT(DISTINCT r.sequence_no) tier_count
FROM app_discount_rule_sets s LEFT JOIN app_discount_rules r ON r.rule_set_id=s.rule_set_id
WHERE s.rule_type='MEMBERSHIP' AND s.status='ACTIVE'
GROUP BY s.rule_set_id,s.shop_id,s.rule_type,s.status,s.effective_from,s.effective_to
ORDER BY s.shop_id NULLS FIRST,s.rule_set_id;
