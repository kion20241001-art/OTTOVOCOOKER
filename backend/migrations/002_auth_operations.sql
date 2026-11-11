CREATE TABLE public_operations (
 scope text NOT NULL, key_digest text NOT NULL, payload_hash text NOT NULL,
 response_encrypted bytea NOT NULL, http_status integer NOT NULL,
 expires_at timestamptz NOT NULL DEFAULT now()+interval '24 hours', PRIMARY KEY(scope,key_digest)
);
