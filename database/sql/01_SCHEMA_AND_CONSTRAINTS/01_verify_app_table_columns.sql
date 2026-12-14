-- Read-only APP table/column inventory. APP DDL source of truth is in
-- 15_APP_MOCK_MIGRATION/01_app_schema.sql; do not replay it on live data.
SELECT table_name, column_id, column_name, data_type, data_length,
       data_precision, data_scale, nullable
FROM user_tab_columns
WHERE SUBSTR(table_name,1,4)='APP_'
ORDER BY table_name, column_id;
