-- 004_super_admin_and_legal.up.sql
-- Agrega rol global de plataforma SUPER_ADMIN (separado de roles por tenant),
-- control de cambio obligatorio de contraseña y registro auditable de aceptación
-- del Marco Legal Integral de LexIAParaguay.

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS platform_role TEXT NOT NULL DEFAULT 'USER'
    CHECK (platform_role IN ('USER', 'SUPER_ADMIN')),
  ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS password_changed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS terms_accepted BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS terms_version TEXT,
  ADD COLUMN IF NOT EXISTS terms_accepted_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_users_platform_role ON users(platform_role);

CREATE TABLE IF NOT EXISTS legal_acceptances (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  terms_version TEXT NOT NULL,
  document_sha256 TEXT NOT NULL,
  accepted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ip_hash TEXT,
  user_agent TEXT
);

CREATE INDEX IF NOT EXISTS idx_legal_acceptances_user_id ON legal_acceptances(user_id);
CREATE INDEX IF NOT EXISTS idx_legal_acceptances_tenant_id ON legal_acceptances(tenant_id);
CREATE INDEX IF NOT EXISTS idx_legal_acceptances_version ON legal_acceptances(terms_version);

-- RLS para legal_acceptances: cada tenant solo lee sus propios registros;
-- el servidor con rol propietario puede consultar de forma global para SUPER_ADMIN.
ALTER TABLE legal_acceptances ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS legal_acceptances_tenant_isolation ON legal_acceptances;
CREATE POLICY legal_acceptances_tenant_isolation ON legal_acceptances
  USING (tenant_id = current_setting('app.current_tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.current_tenant_id', true));

-- Tabla de auditoría global de plataforma (bootstrap SUPER_ADMIN, cambios de rol,
-- accesos a /audit y denegaciones 403 a módulos restringidos).
CREATE TABLE IF NOT EXISTS platform_audit_logs (
  id TEXT PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  actor_user_id TEXT,
  actor_email TEXT,
  action TEXT NOT NULL,
  category TEXT NOT NULL,
  target_path TEXT,
  target_user_id TEXT,
  status_code INTEGER,
  ip_hash TEXT,
  summary TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_platform_audit_logs_created_at ON platform_audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_platform_audit_logs_category ON platform_audit_logs(category);
