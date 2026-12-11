-- Scoped Scout territory administration, independently of payroll and employee administration.
INSERT INTO permissions(key,description) VALUES ('scout.territories.write','Create, edit, archive and assign Scout canvassing territories') ON CONFLICT(key) DO NOTHING;
INSERT INTO roles(key,name,description,scope) VALUES ('scout_admin','Scout Administrator','Manage Scout territories within one business unit','business_unit') ON CONFLICT(key) DO NOTHING;
INSERT INTO role_permissions(role_id,permission_id)
SELECT r.id,p.id FROM roles r CROSS JOIN permissions p WHERE r.key IN ('scout_admin','platform_admin','entity_admin','business_admin') AND p.key='scout.territories.write' ON CONFLICT DO NOTHING;
-- Owner-requested assignment to the verified active linked employee account, no broad admin privileges.
WITH granted AS (
 INSERT INTO user_role_assignments(user_id,role_id,business_unit_id)
 SELECT u.id,r.id,e.business_unit_id FROM users u JOIN employees e ON e.user_id=u.id JOIN scout_field_grants g ON g.employee_id=e.id AND g.revoked_at IS NULL CROSS JOIN roles r
 WHERE u.id='3356524f-9661-4d3c-bfc9-fcead8196bd2'::uuid AND e.id='73387fad-2337-402c-9ae3-d1d04b85144d'::uuid AND e.business_unit_id='6ad80dfd-36a2-4c80-96b3-cfb3eb90d6f3'::uuid AND u.status='active' AND e.status='active' AND r.key='scout_admin'
 ON CONFLICT DO NOTHING RETURNING user_id,business_unit_id
)
INSERT INTO audit_log(business_unit_id,action,resource_type,resource_id,metadata)
SELECT business_unit_id,'scout.admin.granted','user',user_id,'{"role":"scout_admin","source":"owner_requested_migration"}'::jsonb FROM granted;
