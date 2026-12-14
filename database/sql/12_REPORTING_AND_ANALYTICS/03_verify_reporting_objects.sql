-- Read-only inventory and validity check for reporting views/packages.
SELECT object_name, object_type, status FROM user_objects
WHERE object_type IN ('VIEW','PACKAGE','PACKAGE BODY')
 AND (object_name LIKE 'APP\_%' ESCAPE '\' OR object_name LIKE 'VW\_%' ESCAPE '\')
ORDER BY object_type, object_name;
SELECT view_name, text_length FROM user_views ORDER BY view_name;
