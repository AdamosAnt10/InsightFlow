CREATE TABLE users (
    id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name          TEXT NOT NULL,
    email         TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX users_email_key ON users (lower(email));

-- users 1 --- N datasets
CREATE TABLE datasets (
    id         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id    BIGINT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    name       TEXT NOT NULL,
    row_count  BIGINT NOT NULL DEFAULT 0 CHECK (row_count >= 0),
    config     JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX datasets_user_id_idx ON datasets (user_id);

-- datasets 1 --- N dataset_columns
CREATE TABLE dataset_columns (
    dataset_id BIGINT NOT NULL REFERENCES datasets (id) ON DELETE CASCADE,
    position   INTEGER NOT NULL CHECK (position >= 0),
    name       TEXT NOT NULL CHECK (name <> ''),
    type       TEXT NOT NULL CHECK (type IN ('number', 'date', 'category')),
    has_time   BOOLEAN NOT NULL DEFAULT false,
    PRIMARY KEY (dataset_id, position),
    UNIQUE (dataset_id, name)
);

-- The rows of dataset N live in their own table ds_N (columns c0, c1, ...).
-- This trigger drops it with the dataset, also when a user is deleted.
CREATE FUNCTION drop_dataset_table() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    EXECUTE format('DROP TABLE IF EXISTS %I', 'ds_' || OLD.id);
    RETURN NULL;
END $$;
CREATE TRIGGER datasets_drop_table AFTER DELETE ON datasets
    FOR EACH ROW EXECUTE FUNCTION drop_dataset_table();
