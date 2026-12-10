ALTER TABLE user_sessions ADD COLUMN audience text NOT NULL DEFAULT 'web' CHECK (audience IN ('web','scout'));
