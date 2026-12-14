# Legacy SDMS package source

The old `PKG_SDMS_SALES` source is preserved under `../99_ARCHIVE/legacy_sdms`. The live schema has a historical invalid orphan body without its specification; it is not the current APP sales API and must not be replaced or dropped here.

Current APP package specifications and bodies are in `../17_APP_PLSQL`. Use the read-only compilation inventory here to inspect status. APP sales runs through `APP_PKG_SALES.PROCESS_SALE`.
