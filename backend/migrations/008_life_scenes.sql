CREATE TABLE life_scenes (
 id uuid PRIMARY KEY,
 operation_id uuid NOT NULL,
 created_by uuid NOT NULL REFERENCES users(id),
 ip_id uuid REFERENCES ips(id),
 slot smallint NOT NULL CHECK (slot BETWEEN 0 AND 7),
 title text NOT NULL CHECK (length(title) BETWEEN 1 AND 40),
 caption text NOT NULL DEFAULT '' CHECK (length(caption) <= 160),
 moments jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(moments)='array' AND jsonb_array_length(moments)<=3),
 source_sha256 text NOT NULL CHECK (source_sha256 ~ '^[a-f0-9]{64}$'),
 source_bytes integer NOT NULL CHECK (source_bytes BETWEEN 1 AND 33554432),
 status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','validated','published','archived')),
 video_key text,
 poster_key text,
 report jsonb,
 published_by uuid REFERENCES users(id),
 version integer NOT NULL DEFAULT 1 CHECK (version>0),
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(created_by, operation_id),
 CHECK (published_by IS NULL OR published_by <> created_by),
 CHECK (status='draft' OR (video_key IS NOT NULL AND poster_key IS NOT NULL AND report IS NOT NULL)),
 CHECK (status <> 'published' OR published_by IS NOT NULL)
);
CREATE UNIQUE INDEX life_scene_published_slot ON life_scenes
 (COALESCE(ip_id,'00000000-0000-0000-0000-000000000000'::uuid),slot) WHERE status='published';
CREATE INDEX life_scene_list ON life_scenes(created_at DESC);
UPDATE feature_flags SET enabled=true WHERE name='video_uploads';
