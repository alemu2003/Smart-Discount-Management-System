# Staging cleanup gate

The current schema has no durable import-run/status ledger. Matching row counts alone do not prove that every source row was imported correctly; the live causal and household-demographic staging row counts already differ from their destination counts. Therefore this delivery supplies read-only validation and cleanup reconciliation only. It does not create or run a staging DELETE/TRUNCATE procedure.

After a separately approved import-control design records an import as verified, prepare a table-specific cleanup script that checks that status, source/destination reconciliation, and the explicit operator approval. No automated cleanup is part of installation. Preserve the recovery copy and staging source until that approval.
