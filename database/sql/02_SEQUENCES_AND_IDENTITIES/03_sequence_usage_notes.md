# APP sequence usage

Sequence values are independent and may have gaps after rollbacks or failed inserts. Never reset a live sequence using `MAX(id)`. The application obtains IDs from the matching `APP_SEQ_*` sequence inside its transaction. Use `02_verify_app_sequence_coverage.sql` for read-only checks; sequence changes belong in an isolated schema deployment plan.
