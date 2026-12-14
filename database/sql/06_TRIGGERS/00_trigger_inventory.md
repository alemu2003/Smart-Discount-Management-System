# Live SMARTDISCOUNT trigger inventory

Oracle metadata returned five triggers owned by `SMARTDISCOUNT`; all are enabled, valid, and have zero compiler errors. Each actual definition has an individual metadata-extracted DDL file in this folder. The definitions match the original combined source `18_APP_TRIGGERS/01_app_triggers.sql`. No file-only trigger was installed.

| Trigger | Table | Events | Status | Source |
| --- | --- | --- | --- | --- |
| `APP_TRG_CUSTOMERS_UPDATED_AT` | `APP_CUSTOMERS` | BEFORE UPDATE | ENABLED / VALID | `01_app_trg_customers_updated_at.sql` |
| `APP_TRG_DISCOUNT_APPLICATION_VALIDATE` | `APP_DISCOUNT_APPLICATIONS` | BEFORE INSERT OR UPDATE | ENABLED / VALID | `02_app_trg_discount_application_validate.sql` |
| `APP_TRG_PRODUCTS_UPDATED_AT` | `APP_PRODUCTS` | BEFORE UPDATE | ENABLED / VALID | `03_app_trg_products_updated_at.sql` |
| `APP_TRG_SALE_DETAIL_VALIDATE` | `APP_SALE_DETAILS` | BEFORE INSERT OR UPDATE | ENABLED / VALID | `04_app_trg_sale_detail_validate.sql` |
| `APP_TRG_STOCK_MOVEMENT_VALIDATE` | `APP_STOCK_MOVEMENTS` | BEFORE INSERT OR UPDATE | ENABLED / VALID | `05_app_trg_stock_movement_validate.sql` |

Run `06_verify_trigger_inventory.sql` to inspect status. `07_trigger_recovery.md` describes a reviewed recovery approach; it is not an automatic rollback.
