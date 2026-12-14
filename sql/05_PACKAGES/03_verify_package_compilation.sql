-- Read-only package specification/body status and compiler diagnostics.
SELECT object_name, object_type, status, last_ddl_time FROM user_objects
WHERE object_type IN ('PACKAGE','PACKAGE BODY') ORDER BY object_name, object_type;
SELECT name, type, line, position, text FROM user_errors
WHERE type IN ('PACKAGE','PACKAGE BODY') ORDER BY name, type, sequence;
