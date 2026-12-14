-- Read-only example using the current APP reporting view.
SELECT shop_id,shop_code,shop_name,completed_sales,revenue,discounts_granted
FROM app_v_sales_by_shop ORDER BY shop_name;
