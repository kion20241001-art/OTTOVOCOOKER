ALTER TABLE idempotency_records DROP COLUMN response;
ALTER TABLE idempotency_records ADD COLUMN response_encrypted bytea;
