-- Read-only check of the five approved global membership tiers.
WITH expected(sequence_no,min_months,max_months,discount_percent) AS (
 SELECT 1,0,5,0 FROM dual UNION ALL SELECT 2,6,11,1 FROM dual UNION ALL
 SELECT 3,12,23,2 FROM dual UNION ALL SELECT 4,24,35,3 FROM dual UNION ALL SELECT 5,36,NULL,4 FROM dual
), actual AS (
 SELECT r.sequence_no,r.min_months,r.max_months,r.discount_percent
 FROM app_discount_rule_sets s JOIN app_discount_rules r ON r.rule_set_id=s.rule_set_id
 WHERE s.shop_id IS NULL AND s.rule_type='MEMBERSHIP' AND s.status='ACTIVE'
)
SELECT e.sequence_no expected_sequence,a.sequence_no actual_sequence,
 e.min_months expected_min,a.min_months actual_min,e.max_months expected_max,a.max_months actual_max,
 e.discount_percent expected_percent,a.discount_percent actual_percent
FROM expected e FULL OUTER JOIN actual a ON a.sequence_no=e.sequence_no
ORDER BY COALESCE(e.sequence_no,a.sequence_no);
