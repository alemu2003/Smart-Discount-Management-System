-- Read-only APP sequence inventory. Never reset a sequence from MAX(id).
SELECT sequence_name, increment_by, min_value, max_value, cycle_flag,
       order_flag, cache_size, last_number
FROM user_sequences
WHERE SUBSTR(sequence_name,1,8)='APP_SEQ_'
ORDER BY sequence_name;
