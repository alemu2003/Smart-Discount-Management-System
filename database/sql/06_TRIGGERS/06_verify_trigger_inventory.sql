-- Read-only trigger status, timing, events, table, and compiler errors.
SELECT t.trigger_name, t.table_name, t.trigger_type, t.triggering_event,
       t.status, o.status compilation_status,
       (SELECT COUNT(*) FROM user_errors e WHERE e.type='TRIGGER' AND e.name=t.trigger_name) error_count
FROM user_triggers t JOIN user_objects o
 ON o.object_name=t.trigger_name AND o.object_type='TRIGGER'
ORDER BY t.trigger_name;
SELECT name, line, position, text FROM user_errors
WHERE type='TRIGGER' ORDER BY name, sequence;
