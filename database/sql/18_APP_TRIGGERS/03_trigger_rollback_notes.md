# APP trigger change and rollback notes

`01_app_triggers.sql` is retained as combined source. Current individual metadata exports are in `../06_TRIGGERS`. Do not execute either set against the live schema: the triggers already exist and are enabled. For an approved change, capture actual metadata DDL, test in an isolated restore, and prepare a reviewed inverse before production execution. `02_verify_app_triggers.sql` is read-only.
