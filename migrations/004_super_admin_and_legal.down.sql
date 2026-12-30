-- 004_super_admin_and_legal.down.sql
-- Revierte los cambios introducidos en 004_super_admin_and_legal.up.sql

DROP TABLE IF EXISTS platform_audit_logs;
DROP POLICY IF EXISTS legal_acceptances_tenant_isolation ON legal_acceptances;
DROP TABLE IF EXISTS legal_acceptances;

DROP INDEX IF EXISTS idx_users_platform_role;

ALTER TABLE users
  DROP COLUMN IF EXISTS terms_accepted_at,
  DROP COLUMN IF EXISTS terms_version,
  DROP COLUMN IF EXISTS terms_accepted,
  DROP COLUMN IF EXISTS password_changed_at,
  DROP COLUMN IF EXISTS must_change_password,
  DROP COLUMN IF EXISTS platform_role;
