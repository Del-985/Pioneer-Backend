ALTER TABLE user_sessions DROP CONSTRAINT user_sessions_audience_check;
ALTER TABLE user_sessions ADD CONSTRAINT user_sessions_audience_check CHECK (audience IN ('web','scout','admin_mobile'));
