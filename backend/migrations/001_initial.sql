CREATE TABLE users (
 id uuid PRIMARY KEY, phone_digest text UNIQUE NOT NULL, phone_encrypted bytea NOT NULL,
 business_timezone text NOT NULL DEFAULT 'Asia/Shanghai', timezone_confirmed_at timestamptz NOT NULL DEFAULT now(),
 roles text[] NOT NULL DEFAULT '{}', created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE sessions (
 id uuid PRIMARY KEY, owner_user_id uuid NOT NULL REFERENCES users(id), family_id uuid NOT NULL,
 access_digest text UNIQUE NOT NULL, refresh_digest text UNIQUE NOT NULL,
 access_expires_at timestamptz NOT NULL, refresh_expires_at timestamptz NOT NULL,
 revoked_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE consumed_refresh_tokens (
 digest text PRIMARY KEY, family_id uuid NOT NULL, consumed_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE sms_challenges (
 id uuid PRIMARY KEY, phone_digest text NOT NULL, code_digest text NOT NULL,
 attempts integer NOT NULL DEFAULT 0 CHECK(attempts>=0), expires_at timestamptz NOT NULL, consumed_at timestamptz
);
CREATE TABLE rate_limit_buckets (
 bucket_key text PRIMARY KEY, window_start timestamptz NOT NULL, hits integer NOT NULL CHECK(hits>0)
);
CREATE TABLE feature_flags (name text PRIMARY KEY, enabled boolean NOT NULL DEFAULT false);
INSERT INTO feature_flags(name) VALUES
 ('p30_objects'),('p31_object_cabinet'),('p32_relationships'),('relationship_daily_points'),
 ('relationship_thresholds'),('visit_matching'),('object_deletion'),('daily_meal_stamp'),
 ('account_deletion'),('phone_change'),('p22_swipe'),('note_images'),('widgets'),
 ('nfc_activation'),('ar_device_release'),('video_uploads'),('production_admin');
CREATE TABLE series (id uuid PRIMARY KEY, name text NOT NULL);
CREATE TABLE ips (id uuid PRIMARY KEY, name text NOT NULL);
CREATE TABLE products (
 id uuid PRIMARY KEY, external_code text UNIQUE NOT NULL, name text NOT NULL,
 category text NOT NULL, status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published','disabled'))
);
CREATE TABLE sale_styles (
 id uuid PRIMARY KEY, product_id uuid NOT NULL REFERENCES products(id), series_id uuid NOT NULL REFERENCES series(id),
 ip_id uuid NOT NULL REFERENCES ips(id), sku_code text UNIQUE NOT NULL, color text NOT NULL,
 store_url text, published_release_id uuid, status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published','disabled')),
 UNIQUE(id,series_id,ip_id)
);
CREATE TABLE product_measurements (
 id uuid PRIMARY KEY, sale_style_id uuid NOT NULL REFERENCES sale_styles(id), version integer NOT NULL CHECK(version>0),
 measurements_mm jsonb NOT NULL, source_unit text NOT NULL CHECK(source_unit='mm'),
 confirmed_by uuid REFERENCES users(id), confirmed_at timestamptz, evidence_key text,
 UNIQUE(sale_style_id,version)
);
CREATE TABLE model_assets (
 id uuid PRIMARY KEY, owner_user_id uuid NOT NULL REFERENCES users(id), object_key text UNIQUE NOT NULL,
 sha256 text NOT NULL CHECK(sha256 ~ '^[0-9a-f]{64}$'), platform text NOT NULL CHECK(platform IN ('android','ios')),
 format text NOT NULL CHECK(format IN ('glb','usdz')), geometry_hash text NOT NULL,
 runtime_unit text NOT NULL DEFAULT 'm' CHECK(runtime_unit='m'), local_scale jsonb NOT NULL DEFAULT '[1,1,1]' CHECK(local_scale='[1,1,1]'),
 validation_report jsonb, status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','validated','rejected','approved','disabled')),
 uploaded_by uuid NOT NULL REFERENCES users(id), reviewed_by uuid REFERENCES users(id),
 CHECK(reviewed_by IS NULL OR reviewed_by<>uploaded_by), UNIQUE(id,platform)
);
CREATE TABLE sku_asset_releases (
 id uuid PRIMARY KEY, sale_style_id uuid NOT NULL REFERENCES sale_styles(id), version integer NOT NULL CHECK(version>0),
 android_asset_id uuid NOT NULL REFERENCES model_assets(id), ios_asset_id uuid REFERENCES model_assets(id),
 measurement_id uuid NOT NULL REFERENCES product_measurements(id), material_variant text NOT NULL,
 manifest jsonb NOT NULL, created_by uuid NOT NULL REFERENCES users(id), approved_by uuid REFERENCES users(id),
 status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','approved','published','disabled')),
 approved_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(),
 CHECK(approved_by IS NULL OR approved_by<>created_by), UNIQUE(sale_style_id,version), UNIQUE(id,sale_style_id)
);
ALTER TABLE sale_styles ADD CONSTRAINT style_release_fk FOREIGN KEY(published_release_id,id) REFERENCES sku_asset_releases(id,sale_style_id);
CREATE TABLE nfc_cards (
 id uuid PRIMARY KEY, reference_digest text UNIQUE NOT NULL, sale_style_id uuid NOT NULL REFERENCES sale_styles(id),
 owner_user_id uuid REFERENCES users(id), bound_at timestamptz, key_ref text,
 status text NOT NULL DEFAULT 'issued' CHECK(status IN ('issued','disabled')),
 CHECK((owner_user_id IS NULL)=(bound_at IS NULL)), UNIQUE(id,owner_user_id)
);
CREATE TABLE activation_challenges (
 id uuid PRIMARY KEY, owner_user_id uuid NOT NULL REFERENCES users(id), card_id uuid NOT NULL REFERENCES nfc_cards(id),
 nonce text NOT NULL, expires_at timestamptz NOT NULL, used_at timestamptz
);
CREATE TABLE activation_verifications (
 token_digest text PRIMARY KEY, owner_user_id uuid NOT NULL REFERENCES users(id), card_id uuid NOT NULL REFERENCES nfc_cards(id),
 challenge_id uuid UNIQUE NOT NULL REFERENCES activation_challenges(id), expires_at timestamptz NOT NULL, consumed_at timestamptz
);
CREATE TABLE characters (
 id uuid PRIMARY KEY, owner_user_id uuid NOT NULL REFERENCES users(id), ip_id uuid NOT NULL REFERENCES ips(id),
 state jsonb NOT NULL DEFAULT '{}', outfit jsonb NOT NULL DEFAULT '{}', version integer NOT NULL DEFAULT 0,
 UNIQUE(owner_user_id,ip_id), UNIQUE(id,owner_user_id)
);
CREATE TABLE activations (
 id uuid PRIMARY KEY, owner_user_id uuid NOT NULL REFERENCES users(id), card_id uuid UNIQUE NOT NULL REFERENCES nfc_cards(id),
 sale_style_id uuid NOT NULL, series_id uuid NOT NULL, ip_id uuid NOT NULL,
 character_id uuid NOT NULL, operation_id uuid NOT NULL, payload_hash text NOT NULL, result jsonb NOT NULL,
 activated_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(sale_style_id,series_id,ip_id) REFERENCES sale_styles(id,series_id,ip_id),
 FOREIGN KEY(character_id,owner_user_id) REFERENCES characters(id,owner_user_id),
 FOREIGN KEY(card_id,owner_user_id) REFERENCES nfc_cards(id,owner_user_id),
 UNIQUE(owner_user_id,series_id,ip_id,sale_style_id), UNIQUE(owner_user_id,operation_id), UNIQUE(id,owner_user_id)
);
CREATE TABLE pots (
 id uuid PRIMARY KEY, activation_id uuid UNIQUE NOT NULL REFERENCES activations(id),
 owner_user_id uuid NOT NULL REFERENCES users(id), sale_style_id uuid NOT NULL REFERENCES sale_styles(id)
);
CREATE TABLE entitlement_grants (
 id uuid PRIMARY KEY, owner_user_id uuid NOT NULL REFERENCES users(id), activation_id uuid UNIQUE NOT NULL REFERENCES activations(id),
 grant_kind text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE story_instances (
 id uuid PRIMARY KEY, activation_id uuid UNIQUE NOT NULL REFERENCES activations(id), owner_user_id uuid NOT NULL REFERENCES users(id),
 starts_at timestamptz NOT NULL DEFAULT now(), rules_version integer NOT NULL DEFAULT 1
);
CREATE TABLE media (
 id uuid PRIMARY KEY, owner_user_id uuid NOT NULL REFERENCES users(id), operation_id uuid NOT NULL,
 payload_hash text NOT NULL, purpose text NOT NULL CHECK(purpose IN ('meal','receipt','memory')),
 object_key text UNIQUE NOT NULL, expected_bytes bigint NOT NULL CHECK(expected_bytes>0),
 expected_sha256 text NOT NULL CHECK(expected_sha256 ~ '^[0-9a-f]{64}$'),
 status text NOT NULL DEFAULT 'uploading' CHECK(status IN ('uploading','accepted','rejected')),
 validation_report jsonb, created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(owner_user_id,operation_id), UNIQUE(id,owner_user_id)
);
CREATE TABLE pantry_items (
 id uuid PRIMARY KEY, owner_user_id uuid NOT NULL REFERENCES users(id), name text NOT NULL,
 unit text NOT NULL CHECK(unit IN ('mg','ml','count')), balance_units bigint NOT NULL DEFAULT 0 CHECK(balance_units>=0),
 version integer NOT NULL DEFAULT 0 CHECK(version>=0), operation_id uuid NOT NULL, payload_hash text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(owner_user_id,operation_id), UNIQUE(id,owner_user_id), UNIQUE(id,unit)
);
CREATE TABLE meals (
 id uuid PRIMARY KEY, owner_user_id uuid NOT NULL REFERENCES users(id), operation_id uuid NOT NULL, payload_hash text NOT NULL,
 media_id uuid, eaten_at timestamptz NOT NULL, business_timezone text NOT NULL,
 usage_version integer NOT NULL DEFAULT 0 CHECK(usage_version>=0), finished_result text,
 created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(owner_user_id,operation_id), UNIQUE(id,owner_user_id),
 FOREIGN KEY(media_id,owner_user_id) REFERENCES media(id,owner_user_id)
);
CREATE TABLE meal_usages (
 meal_id uuid NOT NULL, pantry_item_id uuid NOT NULL, owner_user_id uuid NOT NULL REFERENCES users(id),
 quantity_units bigint NOT NULL CHECK(quantity_units>=0),
 PRIMARY KEY(meal_id,pantry_item_id),
 FOREIGN KEY(meal_id,owner_user_id) REFERENCES meals(id,owner_user_id),
 FOREIGN KEY(pantry_item_id,owner_user_id) REFERENCES pantry_items(id,owner_user_id)
);
CREATE TABLE stock_ledger (
 id uuid PRIMARY KEY, owner_user_id uuid NOT NULL REFERENCES users(id), pantry_item_id uuid NOT NULL,
 unit text NOT NULL, delta_units bigint NOT NULL CHECK(delta_units<>0),
 ledger_type text NOT NULL CHECK(ledger_type IN ('inbound','usage','loss','correction')),
 operation_id uuid NOT NULL, meal_id uuid, usage_version integer, reason text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(pantry_item_id,owner_user_id) REFERENCES pantry_items(id,owner_user_id),
 FOREIGN KEY(pantry_item_id,unit) REFERENCES pantry_items(id,unit),
 FOREIGN KEY(meal_id,owner_user_id) REFERENCES meals(id,owner_user_id),
 UNIQUE(owner_user_id,operation_id,pantry_item_id), UNIQUE(meal_id,pantry_item_id,usage_version),
 CHECK((ledger_type IN ('usage','loss') AND delta_units<0) OR (ledger_type='inbound' AND delta_units>0) OR ledger_type='correction')
);
CREATE TABLE generation_tasks (
 id uuid PRIMARY KEY, owner_user_id uuid NOT NULL REFERENCES users(id), media_id uuid UNIQUE NOT NULL,
 kind text NOT NULL DEFAULT 'photo_sanitize' CHECK(kind='photo_sanitize'),
 status text NOT NULL DEFAULT 'uploading' CHECK(status IN ('uploading','accepted','queued','running','succeeded','failed','cancelled')),
 cancellable boolean NOT NULL DEFAULT false CHECK(NOT cancellable), input_version integer NOT NULL DEFAULT 1,
 attempts integer NOT NULL DEFAULT 0 CHECK(attempts>=0), available_at timestamptz NOT NULL DEFAULT now(),
 lease_token uuid, lease_until timestamptz, result_key text UNIQUE, error_code text,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(media_id,owner_user_id) REFERENCES media(id,owner_user_id), UNIQUE(id,owner_user_id)
);
CREATE INDEX task_dispatch_idx ON generation_tasks(status,available_at);
CREATE TABLE task_events (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, task_id uuid NOT NULL REFERENCES generation_tasks(id),
 previous_status text, status text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE memories (
 id uuid PRIMARY KEY, owner_user_id uuid NOT NULL REFERENCES users(id), meal_id uuid UNIQUE,
 media_id uuid, task_id uuid UNIQUE, result_key text, deleted_at timestamptz, version integer NOT NULL DEFAULT 0,
 FOREIGN KEY(meal_id,owner_user_id) REFERENCES meals(id,owner_user_id),
 FOREIGN KEY(media_id,owner_user_id) REFERENCES media(id,owner_user_id),
 FOREIGN KEY(task_id,owner_user_id) REFERENCES generation_tasks(id,owner_user_id), UNIQUE(id,owner_user_id)
);
CREATE TABLE task_outputs (task_id uuid PRIMARY KEY REFERENCES generation_tasks(id), object_key text UNIQUE NOT NULL, sha256 text NOT NULL);
CREATE TABLE manual_task_queue (
 task_id uuid PRIMARY KEY REFERENCES generation_tasks(id), reason text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), resolved_at timestamptz
);
CREATE TABLE outbox (
 id uuid PRIMARY KEY, topic text NOT NULL, entity_id uuid NOT NULL, payload jsonb NOT NULL,
 available_at timestamptz NOT NULL DEFAULT now(), sent_at timestamptz, attempts integer NOT NULL DEFAULT 0,
 UNIQUE(topic,entity_id)
);
CREATE TABLE notes (
 id uuid PRIMARY KEY, owner_user_id uuid NOT NULL REFERENCES users(id), character_id uuid NOT NULL,
 body text NOT NULL CHECK(length(body) BETWEEN 1 AND 2000), operation_id uuid NOT NULL, payload_hash text NOT NULL,
 sent_at timestamptz NOT NULL DEFAULT now(), read_at timestamptz,
 FOREIGN KEY(character_id,owner_user_id) REFERENCES characters(id,owner_user_id), UNIQUE(owner_user_id,operation_id)
);
CREATE TABLE reply_jobs (
 note_id uuid PRIMARY KEY REFERENCES notes(id), available_at timestamptz NOT NULL,
 status text NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','succeeded')), rules_version integer NOT NULL DEFAULT 1
);
CREATE TABLE replies (
 id uuid PRIMARY KEY, note_id uuid UNIQUE NOT NULL REFERENCES notes(id), body text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE visit_events (
 id uuid PRIMARY KEY, status text NOT NULL CHECK(status IN ('planned','running','succeeded','cancelled')),
 snapshot jsonb NOT NULL, rules_version integer NOT NULL, starts_at timestamptz, ends_at timestamptz,
 CHECK(ends_at IS NULL OR ends_at>=starts_at)
);
CREATE TABLE visit_participants (
 visit_event_id uuid NOT NULL REFERENCES visit_events(id), character_id uuid NOT NULL,
 owner_user_id uuid NOT NULL REFERENCES users(id), consent_version integer NOT NULL,
 slot smallint NOT NULL CHECK(slot BETWEEN 1 AND 4),
 PRIMARY KEY(visit_event_id,character_id), UNIQUE(visit_event_id,slot),
 FOREIGN KEY(character_id,owner_user_id) REFERENCES characters(id,owner_user_id)
);
CREATE TABLE relationship_events (
 id uuid PRIMARY KEY, owner_user_id uuid NOT NULL REFERENCES users(id), character_id uuid NOT NULL,
 source_key text NOT NULL, points integer NOT NULL DEFAULT 0, rules_version integer NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(character_id,owner_user_id) REFERENCES characters(id,owner_user_id), UNIQUE(owner_user_id,source_key)
);
CREATE TABLE daily_awards (
 id uuid PRIMARY KEY, owner_user_id uuid NOT NULL REFERENCES users(id), award_kind text NOT NULL,
 business_day date NOT NULL, business_timezone text NOT NULL, issued_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(owner_user_id,award_kind,business_day)
);
CREATE TABLE idempotency_records (
 owner_user_id uuid NOT NULL REFERENCES users(id), scope text NOT NULL, key text NOT NULL CHECK(length(key) BETWEEN 8 AND 128),
 payload_hash text NOT NULL, http_status integer, response jsonb,
 created_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL DEFAULT now()+interval '24 hours',
 PRIMARY KEY(owner_user_id,scope,key)
);
CREATE TABLE audit_events (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, actor_user_id uuid REFERENCES users(id), action text NOT NULL,
 entity_id uuid, request_id uuid, details jsonb NOT NULL DEFAULT '{}', created_at timestamptz NOT NULL DEFAULT now()
);
CREATE FUNCTION protect_note() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'immutable note'; END IF;
 IF (to_jsonb(NEW)-'read_at') IS DISTINCT FROM (to_jsonb(OLD)-'read_at') THEN RAISE EXCEPTION 'immutable note'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER immutable_note BEFORE UPDATE OR DELETE ON notes FOR EACH ROW EXECUTE FUNCTION protect_note();
CREATE FUNCTION protect_ledger() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'append-only ledger'; END $$;
CREATE TRIGGER append_only_ledger BEFORE UPDATE OR DELETE ON stock_ledger FOR EACH ROW EXECUTE FUNCTION protect_ledger();
CREATE FUNCTION record_task_transition() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='UPDATE' AND NEW.status<>OLD.status AND NOT (
 (OLD.status='uploading' AND NEW.status IN ('accepted','failed','cancelled')) OR
 (OLD.status='accepted' AND NEW.status='queued') OR
 (OLD.status='queued' AND NEW.status IN ('running','failed')) OR
 (OLD.status='running' AND NEW.status IN ('queued','succeeded','failed')) OR
 (OLD.status='failed' AND NEW.status='queued')
 ) THEN RAISE EXCEPTION 'illegal task transition'; END IF;
 IF TG_OP='INSERT' OR NEW.status<>OLD.status THEN
  INSERT INTO task_events(task_id,previous_status,status) VALUES(NEW.id,CASE WHEN TG_OP='UPDATE' THEN OLD.status END,NEW.status);
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER task_transition AFTER INSERT OR UPDATE ON generation_tasks FOR EACH ROW EXECUTE FUNCTION record_task_transition();
CREATE FUNCTION freeze_release() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF OLD.status IN ('approved','published','disabled') AND
 (to_jsonb(OLD)-'status') IS DISTINCT FROM (to_jsonb(NEW)-'status') THEN RAISE EXCEPTION 'immutable release'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER immutable_release BEFORE UPDATE ON sku_asset_releases FOR EACH ROW EXECUTE FUNCTION freeze_release();
