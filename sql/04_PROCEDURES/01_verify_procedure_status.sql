-- Read-only procedure compilation and errors.
SELECT o.object_name, o.status, o.last_ddl_time,
 (SELECT COUNT(*) FROM user_errors e WHERE e.name=o.object_name AND e.type=o.object_type) error_count
FROM user_objects o WHERE o.object_type='PROCEDURE' ORDER BY o.object_name;
SELECT name, type, line, position, text FROM user_errors
WHERE type='PROCEDURE' ORDER BY name, sequence;
