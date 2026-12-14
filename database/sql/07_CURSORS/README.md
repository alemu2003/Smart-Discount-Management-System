# Explicit cursors

`PKG_SDMS_STAGING` uses explicit cursor `C_STAGING` to report the eight actual staging tables and their optimizer row estimates without reading or changing staged rows. `PR_VALIDATE_STAGING_DATA` uses explicit cursor `C_ISSUES` to stream read-only issue aggregates into a CLOB report. `PKG_SDMS_SALES` uses cursor `C_ITEMS` to normalize duplicate product lines and process catalogue locks in ascending product ID order.

The package sources are in `11_STAGING_AND_DATA_CLEANUP` and `05_PACKAGES`. No cursor is represented as a standalone database object.
