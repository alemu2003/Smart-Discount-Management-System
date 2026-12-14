# Trigger recovery notes

The individual SQL files reproduce actual live definitions and include the observed enabled state. Do not rerun them over existing production triggers. Before a separately approved repair, capture current DDL and status, assess dependencies, and test on an isolated restored schema.

Example only, deliberately commented:

```sql
-- ALTER TRIGGER APP_TRG_CUSTOMERS_UPDATED_AT DISABLE;
-- ALTER TRIGGER APP_TRG_CUSTOMERS_UPDATED_AT ENABLE;
```

After an authorized repair, verify `USER_TRIGGERS.STATUS`, `USER_OBJECTS.STATUS`, and `USER_ERRORS` and test dependent behavior in isolation.
