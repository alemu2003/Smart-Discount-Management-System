-- Read-only verification for the five APP triggers in the retained combined source.
SELECT trigger_name, table_name, trigger_type, triggering_event, status
FROM user_triggers WHERE trigger_name LIKE 'APP\_TRG\_%' ESCAPE '\'
ORDER BY trigger_name;
