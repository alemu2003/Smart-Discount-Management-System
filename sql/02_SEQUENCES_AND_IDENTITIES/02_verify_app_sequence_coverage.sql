-- Read-only APP sequence inventory and object status.
SELECT s.sequence_name, o.status object_status, s.increment_by,
       s.min_value, s.max_value, s.cycle_flag, s.order_flag, s.cache_size
FROM user_sequences s JOIN user_objects o
  ON o.object_name=s.sequence_name AND o.object_type='SEQUENCE'
WHERE s.sequence_name LIKE 'APP\_SEQ\_%' ESCAPE '\'
ORDER BY s.sequence_name;

SELECT sequence_name FROM user_sequences
WHERE sequence_name IN ('APP_SEQ_CATEGORY','APP_SEQ_CUSTOMER','APP_SEQ_PRODUCT',
 'APP_SEQ_SUPPLIER','APP_SEQ_MEMBERSHIP','APP_SEQ_RULE_SET','APP_SEQ_RULE',
 'APP_SEQ_SALE','APP_SEQ_SALE_DETAIL','APP_SEQ_DISCOUNT_APPLICATION',
 'APP_SEQ_PAYMENT','APP_SEQ_STOCK_MOVEMENT','APP_SEQ_AUDIT','APP_SEQ_NOTIFICATION',
 'APP_SEQ_MIGRATION_RUN','APP_SEQ_MIGRATION_ID_MAP') ORDER BY sequence_name;
