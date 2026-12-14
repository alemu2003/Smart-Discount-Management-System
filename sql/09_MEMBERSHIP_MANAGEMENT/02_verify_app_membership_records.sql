-- Read-only membership table summary by shop/status; no customer PII.
SELECT shop_id,status,COUNT(*) membership_count,
       MIN(start_date) first_start_date,MAX(end_date) latest_end_date
FROM app_memberships GROUP BY shop_id,status ORDER BY shop_id,status;
