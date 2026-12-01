CREATE TABLE evidence_archive_identity (
    singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
    archive_id uuid NOT NULL UNIQUE DEFAULT gen_random_uuid()
);
INSERT INTO evidence_archive_identity DEFAULT VALUES;

CREATE TABLE evidence_operations (
    operation_id uuid PRIMARY KEY,
    segment_sha256 text NOT NULL CHECK (segment_sha256 ~ '^[0-9a-f]{64}$'),
    endpoint text NOT NULL,
    kind text NOT NULL CHECK (kind IN ('identity','poll','latest','finalized')),
    expected_revision bigint CHECK (expected_revision >= 0),
    source_id integer REFERENCES sources (id),
    captured_at timestamptz NOT NULL,
    recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    result jsonb NOT NULL,
    CHECK ((kind = 'poll') = (expected_revision IS NOT NULL))
);

CREATE TABLE evidence_receipts (
    receipt_id uuid PRIMARY KEY,
    operation_id uuid NOT NULL REFERENCES evidence_operations (operation_id),
    source_id integer REFERENCES sources (id),
    raw_response_id bigint,
    method text NOT NULL,
    request_sha256 text NOT NULL CHECK (request_sha256 ~ '^[0-9a-f]{64}$'),
    response_sha256 text NOT NULL CHECK (response_sha256 ~ '^[0-9a-f]{64}$'),
    byte_length integer NOT NULL CHECK (byte_length BETWEEN 0 AND 33554432),
    captured_at timestamptz NOT NULL,
    attempt smallint NOT NULL CHECK (attempt BETWEEN 1 AND 9),
    status text NOT NULL CHECK (status IN ('archived','unresolved')),
    reason text,
    UNIQUE (raw_response_id),
    FOREIGN KEY (source_id, raw_response_id) REFERENCES rpc_responses (source_id, id),
    CHECK (
        (status = 'archived' AND source_id IS NOT NULL AND raw_response_id IS NOT NULL AND reason IS NULL)
        OR (status = 'unresolved' AND raw_response_id IS NULL AND reason IS NOT NULL)
    )
);
CREATE INDEX evidence_receipts_by_operation ON evidence_receipts (operation_id);
CREATE INDEX evidence_operations_by_endpoint ON evidence_operations (endpoint, recorded_at DESC);
