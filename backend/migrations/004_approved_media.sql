ALTER TABLE media ADD COLUMN accepted_key text UNIQUE;
ALTER TABLE media ADD CONSTRAINT accepted_media_key CHECK((status='accepted')=(accepted_key IS NOT NULL));
