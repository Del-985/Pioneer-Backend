-- Employee bearer sessions must never be accepted as browser cookies.
ALTER TABLE user_sessions DROP CONSTRAINT user_sessions_audience_check;
ALTER TABLE user_sessions ADD CONSTRAINT user_sessions_audience_check
  CHECK (audience IN ('web','scout','admin_mobile','employee'));

-- Old employee bearer credentials and web cookies share the same audience.
-- Invalidate every outstanding web session rather than guessing provenance.
UPDATE user_sessions SET revoked_at = now()
WHERE audience = 'web' AND revoked_at IS NULL AND expires_at > now();

-- Historical HTTP response logs may also contain customer cookies.
-- Revoke outstanding customer sessions as a precaution.
UPDATE customer_portal_sessions SET revoked_at = now()
WHERE revoked_at IS NULL AND expires_at > now();
