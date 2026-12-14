# Operational schema migration: staged run and recovery procedure

This is an operator procedure for `central_admin_operational_schema.sql`. It does not execute SQL and is not authorization to run the migration. Oracle DDL commits independently; the full file is intentionally a guarded initial run, not safe to restart from its first line after a failure.

## Before the initial run

1. Take and verify a database backup using the normal SMARTDISCOUNT backup procedure.
2. Save a spool/log of the SQL*Plus/SQLcl output. Record the migration file checksum, database/schema/service, run time, operator, and last completed `PROMPT PHASE`/statement.
3. Run the preflight at the top of the migration. It must report every explicitly named table, sequence, constraint, and index as unused. If it reports any collision, stop and inspect metadata; do not rename, drop, or overwrite that object as a shortcut.
4. Execute only with explicit approval. Preserve the output from every statement because successful DDL before an error remains committed.

## Phases

The migration phases are: (1) customer, membership, catalogue; (2) versioned discount sets/rules/exclusions; (3) sales and sale details; and (4) audit/settings plus seed rows. Named sequences are created immediately after initial preflight. Each successful `CREATE TABLE`, `CREATE INDEX`, and `CREATE SEQUENCE` persists independently. The final default currency, lock row, and five global membership tiers are one PL/SQL DML unit and commit together at the final `COMMIT`.

## If any statement fails

1. Stop execution immediately. Do not rerun the original migration: its all-object preflight will stop on valid objects already created, and blindly bypassing that guard risks duplicate or mismatched definitions.
2. Do not run `DROP`, `TRUNCATE`, `DELETE`, or corrective `ALTER` statements. Do not touch imported/history/staging tables.
3. Using a read-only connection, inventory the target names across `USER_OBJECTS`, `USER_TABLES`, `USER_TAB_COLUMNS`, `USER_CONSTRAINTS`, `USER_INDEXES`, `USER_SEQUENCES`, and `SDMS_SYSTEM_SETTINGS`. Also inspect `SDMS_DISCOUNT_RULE_SETS` and `SDMS_DISCOUNT_RULES` seed rows if those tables exist. Compare definitions with the migration and saved run log.
4. Classify every planned item as **MATCH** (exists and matches the migration), **MISSING** (not present), **DRIFT** (present but definition differs), or **CONFLICT** (same name belongs to another object or incompatible definition). Record the classification in a copy of the migration run log.
5. For MATCH items, preserve and skip the corresponding DDL. For MISSING items, prepare a reviewed continuation containing only the missing statements in dependency order: sequences; base tables; rule-set tables; sales tables; audit/settings tables; indexes/constraints not already present; then seed DML. Re-run read-only metadata checks against that continuation before approval/execution.
6. For DRIFT or CONFLICT, stop and prepare a new reviewed reconciliation migration. Do not repair by dropping or changing an existing object in place without separate explicit approval. Preserve object data and historical tables.
7. If the final seed PL/SQL block did not complete, inspect rows before retrying. Insert only missing, exact setting keys and the exact complete global five-tier rule set in a single transaction. If any seed key/rule-set rows exist but differ, classify as DRIFT and stop; do not duplicate or silently replace them.
8. After a reviewed continuation, rerun the read-only postflight checks: all ten tables; all named constraints and indexes; all eight named sequences; both settings keys; exactly one active, unbounded global MEMBERSHIP set with the five approved rule rows and rates. Save the query results with the migration record.

## Read-only inventory queries

Run only after a failure or as pre/postflight inspection; these queries do not change data. The final two data queries require their named tables to exist; run them only after confirming those tables in `USER_TABLES`.

```sql
SELECT OBJECT_NAME, OBJECT_TYPE, STATUS
FROM USER_OBJECTS
WHERE OBJECT_NAME LIKE 'SDMS\_%' ESCAPE '\'
   OR OBJECT_NAME LIKE 'SEQ\_SDMS\_%' ESCAPE '\'
ORDER BY OBJECT_TYPE, OBJECT_NAME;

SELECT TABLE_NAME, COLUMN_ID, COLUMN_NAME, DATA_TYPE, DATA_LENGTH,
       DATA_PRECISION, DATA_SCALE, NULLABLE, DATA_DEFAULT
FROM USER_TAB_COLUMNS
WHERE TABLE_NAME IN (
  'SDMS_CUSTOMERS','SDMS_MEMBERSHIPS','SDMS_PRODUCT_CATALOG',
  'SDMS_DISCOUNT_RULE_SETS','SDMS_DISCOUNT_RULES','SDMS_DISCOUNT_RULE_EXCLUSIONS',
  'SDMS_SALES','SDMS_SALE_DETAILS','SDMS_AUDIT_LOG','SDMS_SYSTEM_SETTINGS'
)
ORDER BY TABLE_NAME, COLUMN_ID;

SELECT TABLE_NAME, CONSTRAINT_NAME, CONSTRAINT_TYPE, STATUS, VALIDATED
FROM USER_CONSTRAINTS
WHERE TABLE_NAME LIKE 'SDMS\_%' ESCAPE '\'
ORDER BY TABLE_NAME, CONSTRAINT_NAME;

SELECT TABLE_NAME, INDEX_NAME, UNIQUENESS, STATUS
FROM USER_INDEXES
WHERE TABLE_NAME LIKE 'SDMS\_%' ESCAPE '\'
ORDER BY TABLE_NAME, INDEX_NAME;

SELECT SEQUENCE_NAME, INCREMENT_BY, CACHE_SIZE, CYCLE_FLAG, LAST_NUMBER
FROM USER_SEQUENCES
WHERE SEQUENCE_NAME LIKE 'SEQ\_SDMS\_%' ESCAPE '\'
ORDER BY SEQUENCE_NAME;

SELECT SETTING_KEY, DBMS_LOB.SUBSTR(SETTING_VALUE, 100, 1) SETTING_VALUE
FROM SDMS_SYSTEM_SETTINGS
WHERE SETTING_KEY IN ('OPERATIONAL_CURRENCY_CODE','DISCOUNT_GLOBAL_LOCK')
ORDER BY SETTING_KEY;

SELECT S.RULE_SET_ID, S.RULE_TYPE, S.SHOP_ID, S.EFFECTIVE_FROM,
       S.EFFECTIVE_TO, S.STATUS, R.RULE_SEQUENCE, R.MIN_MONTHS,
       R.MAX_MONTHS, R.DISCOUNT_PERCENT
FROM SDMS_DISCOUNT_RULE_SETS S
LEFT JOIN SDMS_DISCOUNT_RULES R ON R.RULE_SET_ID = S.RULE_SET_ID
WHERE S.RULE_TYPE = 'MEMBERSHIP'
ORDER BY S.RULE_SET_ID, R.RULE_SEQUENCE;
```

The migration guard checks the exact planned names. The broad inventory queries above are for review and recovery only; they are not instructions to alter unrelated SDMS objects.
