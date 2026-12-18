CREATE TABLE meal_usage_operations (
 owner_user_id uuid NOT NULL REFERENCES users(id), operation_id uuid NOT NULL,
 meal_id uuid NOT NULL, payload_hash text NOT NULL, response jsonb NOT NULL,
 PRIMARY KEY(owner_user_id,operation_id), FOREIGN KEY(meal_id,owner_user_id) REFERENCES meals(id,owner_user_id)
);
