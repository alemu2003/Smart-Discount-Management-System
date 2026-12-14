# Procedure invocation safety

Review signatures with `USER_ARGUMENTS` before invocation. Do not execute write-capable procedures on production as a verification step. Use a disposable restored schema and explicit fixtures; confirm transaction boundaries and output parameters there. `01_verify_procedure_status.sql` reports compilation errors without invoking business operations.
