# Trigger policy

SMARTDISCOUNT currently has five APP triggers. Their actual live DDL, enabled state, and verification steps are recorded in `00_trigger_inventory.md` and the individual SQL files in this folder. A project SQL file does not prove that a trigger exists in Oracle; compare with `USER_TRIGGERS` and `USER_OBJECTS`.

The five APP triggers validate sale details, discount applications, and stock movements, and maintain customer/product update timestamps. Do not add duplicate audit triggers or rerun DDL over existing objects without a separately approved isolated change plan.
