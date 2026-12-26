ALTER TABLE datasets
    ADD COLUMN file_type TEXT NOT NULL DEFAULT 'csv' CHECK (file_type IN ('csv', 'xlsx')),
    ADD COLUMN parent_id BIGINT REFERENCES datasets (id) ON DELETE SET NULL,
    ADD COLUMN cleaning  JSONB;
CREATE INDEX datasets_parent_id_idx ON datasets (parent_id);

-- dataset_name is a copy, so the entry still reads well after the dataset is deleted.
CREATE TABLE activity (
    id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id      BIGINT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    kind         TEXT NOT NULL CHECK (kind IN ('upload', 'clean', 'analysis', 'report', 'delete')),
    dataset_id   BIGINT REFERENCES datasets (id) ON DELETE SET NULL,
    dataset_name TEXT NOT NULL,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX activity_user_id_idx ON activity (user_id, id DESC);
CREATE INDEX activity_dataset_id_idx ON activity (dataset_id);
-- At most one 'analysis' entry per dataset per (UTC) day.
CREATE UNIQUE INDEX activity_daily_analysis_key
    ON activity (dataset_id, ((created_at AT TIME ZONE 'UTC')::date)) WHERE kind = 'analysis';

CREATE TABLE reports (
    id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id      BIGINT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    dataset_id   BIGINT REFERENCES datasets (id) ON DELETE SET NULL,
    dataset_name TEXT NOT NULL,
    title        TEXT NOT NULL,
    content      JSONB NOT NULL,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX reports_user_id_idx ON reports (user_id, id DESC);
CREATE INDEX reports_dataset_id_idx ON reports (dataset_id);
