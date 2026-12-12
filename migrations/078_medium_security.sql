CREATE TABLE customer_registration_codes (
 site_id uuid NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
 email text NOT NULL,
 token_hash text NOT NULL,
 expires_at timestamptz NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(site_id,email)
);
CREATE INDEX customer_registration_expiry_idx ON customer_registration_codes(expires_at);
CREATE FUNCTION revoke_disabled_user_sessions() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.status <> 'active' OR OLD.status <> 'active' THEN
  UPDATE user_sessions SET revoked_at=COALESCE(revoked_at,now()) WHERE user_id=NEW.id AND revoked_at IS NULL;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER users_revoke_disabled_sessions AFTER UPDATE OF status ON users FOR EACH ROW WHEN(OLD.status IS DISTINCT FROM NEW.status) EXECUTE FUNCTION revoke_disabled_user_sessions();
CREATE FUNCTION revoke_disabled_customer_sessions() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.status <> 'active' OR OLD.status <> 'active' THEN
  UPDATE customer_portal_sessions SET revoked_at=COALESCE(revoked_at,now()) WHERE account_id=NEW.id AND revoked_at IS NULL;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER customer_accounts_revoke_disabled_sessions AFTER UPDATE OF status ON customer_portal_accounts FOR EACH ROW WHEN(OLD.status IS DISTINCT FROM NEW.status) EXECUTE FUNCTION revoke_disabled_customer_sessions();
CREATE FUNCTION revoke_inactive_customer_sessions() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 UPDATE customer_portal_sessions SET revoked_at=COALESCE(revoked_at,now()) WHERE account_id IN (SELECT id FROM customer_portal_accounts WHERE customer_id=NEW.id) AND revoked_at IS NULL;
 RETURN NEW;
END $$;
CREATE TRIGGER customers_revoke_status_sessions AFTER UPDATE OF status ON customers FOR EACH ROW WHEN(OLD.status IS DISTINCT FROM NEW.status) EXECUTE FUNCTION revoke_inactive_customer_sessions();
UPDATE user_sessions SET revoked_at=now() WHERE revoked_at IS NULL AND user_id IN (SELECT id FROM users WHERE status<>'active');
UPDATE customer_portal_sessions SET revoked_at=now() WHERE revoked_at IS NULL AND account_id IN (SELECT a.id FROM customer_portal_accounts a JOIN customers c ON c.id=a.customer_id WHERE a.status<>'active' OR c.status<>'active');
