-- Read-only index validity and indexed-column inventory for APP tables.
SELECT i.table_name, i.index_name, i.uniqueness, i.status, i.visibility,
       LISTAGG(c.column_name, ', ') WITHIN GROUP (ORDER BY c.column_position) columns_indexed
FROM user_indexes i JOIN user_ind_columns c ON c.index_name=i.index_name
WHERE SUBSTR(i.table_name,1,4)='APP_'
GROUP BY i.table_name,i.index_name,i.uniqueness,i.status,i.visibility
ORDER BY i.table_name,i.index_name;
