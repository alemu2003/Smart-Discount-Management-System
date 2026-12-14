-- Read-only integrity inventory for APP constraints.
SELECT c.table_name, c.constraint_name, c.constraint_type, c.status, c.validated,
       cc.column_name, cc.position, c.r_constraint_name
FROM user_constraints c
LEFT JOIN user_cons_columns cc ON cc.constraint_name = c.constraint_name
WHERE c.table_name LIKE 'APP\_%' ESCAPE '\'
ORDER BY c.table_name, c.constraint_name, cc.position;

SELECT table_name, constraint_name, status, validated, delete_rule
FROM user_constraints
WHERE constraint_type = 'R' AND table_name LIKE 'APP\_%' ESCAPE '\'
ORDER BY table_name, constraint_name;
