ALTER TABLE generation_tasks ADD COLUMN target_memory_id uuid UNIQUE;
ALTER TABLE generation_tasks ADD CONSTRAINT task_target_owner FOREIGN KEY(target_memory_id,owner_user_id) REFERENCES memories(id,owner_user_id);
CREATE TABLE reply_templates (
 id uuid PRIMARY KEY, version integer NOT NULL, body text NOT NULL,
 status text NOT NULL CHECK(status IN ('draft','published','disabled')),
 created_by uuid NOT NULL REFERENCES users(id), approved_by uuid REFERENCES users(id),
 CHECK(approved_by IS NULL OR approved_by<>created_by)
);
CREATE TRIGGER immutable_reply BEFORE UPDATE OR DELETE ON replies FOR EACH ROW EXECUTE FUNCTION protect_ledger();
