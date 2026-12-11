-- Only scoped administrators can remove Scout interaction history.
INSERT INTO permissions(key,description) VALUES ('scout.interactions.remove','Remove erroneous Scout interactions within the authorized business unit') ON CONFLICT(key) DO NOTHING;
INSERT INTO role_permissions(role_id,permission_id)
SELECT r.id,p.id FROM roles r CROSS JOIN permissions p
WHERE r.key IN ('scout_admin','platform_admin','entity_admin','business_admin') AND p.key='scout.interactions.remove'
ON CONFLICT DO NOTHING;
