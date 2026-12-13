CREATE TABLE user_mfa (
 user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 secret_ciphertext text NOT NULL,
 last_step bigint NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE user_mfa_recovery (
 user_id uuid NOT NULL REFERENCES user_mfa(user_id) ON DELETE CASCADE,
 code_hash text NOT NULL,
 PRIMARY KEY(user_id, code_hash)
);
CREATE TABLE user_trusted_devices (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id uuid NOT NULL REFERENCES user_mfa(user_id) ON DELETE CASCADE,
 token_hash text NOT NULL UNIQUE,
 name text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 last_used_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz NOT NULL
);
CREATE INDEX user_trusted_devices_user_idx ON user_trusted_devices(user_id);
CREATE FUNCTION clear_trusted_devices_on_security_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF OLD.password_hash IS DISTINCT FROM NEW.password_hash OR OLD.status IS DISTINCT FROM NEW.status THEN
   DELETE FROM user_trusted_devices WHERE user_id = NEW.id;
 END IF;
 RETURN NEW;
END;
$$;
CREATE TRIGGER users_clear_trusted_devices AFTER UPDATE OF password_hash,status ON users
 FOR EACH ROW EXECUTE FUNCTION clear_trusted_devices_on_security_change();
