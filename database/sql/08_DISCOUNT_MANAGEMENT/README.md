# Discount source status

Historical `PKG_SDMS_DISCOUNT` and `FN_GET_MEMBERSHIP_DISCOUNT` source is retained in `../99_ARCHIVE/legacy_sdms`. Current pricing reads APP rule sets and rules through APP database packages; see `../17_APP_PLSQL` and `../09_MEMBERSHIP_MANAGEMENT`.

Use `01_verify_app_discount_rule_sets.sql` to inspect active complete policies. Never install the archived legacy objects for the current desktop application.
