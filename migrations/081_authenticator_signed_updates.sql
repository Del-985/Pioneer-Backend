CREATE TABLE authenticator_update_staging (
 sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
 part integer NOT NULL CHECK (part BETWEEN 0 AND 63),
 content bytea NOT NULL CHECK (octet_length(content) BETWEEN 1 AND 393216),
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (sha256,part)
);
CREATE TABLE authenticator_update_bundles (
 sha256 text PRIMARY KEY CHECK (sha256 ~ '^[0-9a-f]{64}$'),
 content bytea NOT NULL CHECK (octet_length(content) BETWEEN 1 AND 16777216),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE authenticator_update_releases (
 runtime text PRIMARY KEY CHECK (runtime ~ '^[0-9a-f]{64}$'),
 sequence integer NOT NULL CHECK(sequence > 0),
 sha256 text NOT NULL REFERENCES authenticator_update_bundles(sha256),
 manifest text NOT NULL,
 signature text NOT NULL,
 published_at timestamptz NOT NULL DEFAULT now()
);
