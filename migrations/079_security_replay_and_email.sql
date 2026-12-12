ALTER TABLE bookkeeping_idempotency_keys ADD COLUMN authorization_fingerprint text;
CREATE TABLE customer_email_change_codes (
 account_id uuid PRIMARY KEY REFERENCES customer_portal_accounts(id) ON DELETE CASCADE,
 email citext NOT NULL,
 token_hash text NOT NULL,
 password_hash text NOT NULL,
 expires_at timestamptz NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX customer_email_change_expiry_idx ON customer_email_change_codes(expires_at);
