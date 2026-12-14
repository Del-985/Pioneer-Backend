ALTER TABLE user_trusted_devices ADD COLUMN audience text NOT NULL DEFAULT 'web' CHECK (audience IN ('web','admin_mobile'));
