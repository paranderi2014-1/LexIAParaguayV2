export type EnvScope = 'secret' | 'public' | 'config';

export interface EnvAuditItem {
  name: string;
  scope: EnvScope;
  configured: boolean;
  requiredForCurrentMode: boolean;
  defaultValue?: string;
  note: string;
}

// Valores seguros por defecto en código (sin requerir variables de entorno manuales)
export const DEFAULT_SESSION_TTL_HOURS = 12;
export const DEFAULT_SESSION_COOKIE_SAMESITE: 'lax' | 'strict' | 'none' = 'lax';
export const DEFAULT_AI_MAX_CONCURRENCY = 4;
export const DEFAULT_AI_TIMEOUT_MS = 60_000;
export const DEFAULT_MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB
export const DEFAULT_RATE_LIMIT_AI_PER_MINUTE = 30;
export const DEFAULT_RATE_LIMIT_API_PER_MINUTE = 240;
export const DEFAULT_PG_POOL_MAX = 5;

export interface RuntimeEnvConfig {
  nodeEnv: string;
  isProduction: boolean;
  port: number;
  allowedOrigins: string[];
  databaseUrlConfigured: boolean;
  databaseSsl: boolean;
  pgPoolMax: number;
  sessionSecretConfigured: boolean;
  sessionTtlHours: number;
  sessionCookieSameSite: 'lax' | 'strict' | 'none';
  geminiApiKeyConfigured: boolean;
  aiMaxConcurrency: number;
  aiTimeoutMs: number;
  maxUploadBytes: number;
  rateLimitAiPerMinute: number;
  rateLimitApiPerMinute: number;
  adminBootstrapEmailConfigured: boolean;
  adminBootstrapPasswordConfigured: boolean;
  adminForcePasswordChange: boolean;
  adminBootstrapReset: boolean;
  legalTermsVersion: string;
}

function parsePort(raw: string): number {
  const n = Number(raw.trim());
  if (!Number.isFinite(n) || n <= 0 || n > 65535) return 3000;
  return Math.floor(n);
}

export function getAiMaxConcurrency(): number {
  return DEFAULT_AI_MAX_CONCURRENCY;
}

export function getAiTimeoutMs(): number {
  return DEFAULT_AI_TIMEOUT_MS;
}

export function getPgPoolMax(): number {
  return DEFAULT_PG_POOL_MAX;
}

export function getSessionTtlHours(): number {
  return DEFAULT_SESSION_TTL_HOURS;
}

export function getSessionCookieSameSite(): 'lax' | 'strict' | 'none' {
  return DEFAULT_SESSION_COOKIE_SAMESITE;
}

export function getMaxUploadBytes(): number {
  return DEFAULT_MAX_UPLOAD_BYTES;
}

export function getRateLimitAiPerMinute(): number {
  return DEFAULT_RATE_LIMIT_AI_PER_MINUTE;
}

export function getRateLimitApiPerMinute(): number {
  return DEFAULT_RATE_LIMIT_API_PER_MINUTE;
}

export function resolveDatabaseSsl(databaseUrl?: string): boolean {
  const conn = (databaseUrl ?? process.env.DATABASE_URL ?? '').trim().toLowerCase();
  if (!conn) return false;
  if (
    conn.includes('sslmode=require') ||
    conn.includes('sslmode=verify-full') ||
    conn.includes('sslmode=verify-ca')
  ) {
    return true;
  }
  return process.env.NODE_ENV === 'production' && !conn.includes('localhost') && !conn.includes('127.0.0.1');
}

export function getAllowedOrigins(): string[] {
  const raw = process.env.ALLOWED_ORIGIN?.trim() || '';
  if (!raw) return [];
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export function getRuntimeEnvConfig(): RuntimeEnvConfig {
  const nodeEnv = (process.env.NODE_ENV || 'development').trim();
  const isProduction = nodeEnv === 'production';
  const dbUrl = process.env.DATABASE_URL?.trim() || '';

  return {
    nodeEnv,
    isProduction,
    port: parsePort(process.env.PORT || ''),
    allowedOrigins: getAllowedOrigins(),
    databaseUrlConfigured: Boolean(dbUrl),
    databaseSsl: resolveDatabaseSsl(dbUrl),
    pgPoolMax: DEFAULT_PG_POOL_MAX,
    sessionSecretConfigured: Boolean(
      process.env.SESSION_SECRET?.trim() && process.env.SESSION_SECRET.trim().length >= 24
    ),
    sessionTtlHours: DEFAULT_SESSION_TTL_HOURS,
    sessionCookieSameSite: DEFAULT_SESSION_COOKIE_SAMESITE,
    geminiApiKeyConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
    aiMaxConcurrency: DEFAULT_AI_MAX_CONCURRENCY,
    aiTimeoutMs: DEFAULT_AI_TIMEOUT_MS,
    maxUploadBytes: DEFAULT_MAX_UPLOAD_BYTES,
    rateLimitAiPerMinute: DEFAULT_RATE_LIMIT_AI_PER_MINUTE,
    rateLimitApiPerMinute: DEFAULT_RATE_LIMIT_API_PER_MINUTE,
    adminBootstrapEmailConfigured: Boolean(process.env.ADMIN_BOOTSTRAP_EMAIL?.trim()),
    adminBootstrapPasswordConfigured: Boolean(process.env.ADMIN_BOOTSTRAP_PASSWORD?.trim()),
    adminForcePasswordChange: process.env.ADMIN_FORCE_PASSWORD_CHANGE === 'true',
    adminBootstrapReset: process.env.ADMIN_BOOTSTRAP_RESET === 'true',
    legalTermsVersion: (process.env.LEGAL_TERMS_VERSION || '2026-12-20').trim(),
  };
}

/**
 * Validación mínima orientada a Gemini API nativo (sin exigir variables locales
 * de Ollama, Tesseract, disco ni límites manuales).
 */
export function validateConditionalEnv(): {
  missingRequiredVars: string[];
  optionalMissingVars: string[];
  warnings: string[];
  effectiveAiMode: 'gemini' | 'none';
} {
  const cfg = getRuntimeEnvConfig();
  const missingRequiredVars: string[] = [];
  const optionalMissingVars: string[] = [];
  const warnings: string[] = [];

  const effectiveAiMode: 'gemini' | 'none' = cfg.geminiApiKeyConfigured ? 'gemini' : 'none';
  if (!cfg.geminiApiKeyConfigured) {
    optionalMissingVars.push('GEMINI_API_KEY');
    warnings.push('GEMINI_API_KEY no detectada en el entorno del servidor; se inyecta automáticamente en AI Studio.');
  }
  if (!cfg.databaseUrlConfigured) {
    optionalMissingVars.push('DATABASE_URL');
  }
  if (!cfg.sessionSecretConfigured) {
    optionalMissingVars.push('SESSION_SECRET');
  }

  return { missingRequiredVars, optionalMissingVars, warnings, effectiveAiMode };
}

/**
 * Inventario administrativo (solo nombres y estado booleano, nunca valores).
 */
export function buildEnvStatusSummary(): EnvAuditItem[] {
  const cfg = getRuntimeEnvConfig();
  return [
    {
      name: 'GEMINI_API_KEY',
      scope: 'secret',
      configured: cfg.geminiApiKeyConfigured,
      requiredForCurrentMode: false,
      note: 'Inyectada automáticamente por AI Studio en el servidor.',
    },
    {
      name: 'DATABASE_URL',
      scope: 'secret',
      configured: cfg.databaseUrlConfigured,
      requiredForCurrentMode: false,
      note: 'Opcional. Si no está definida, usa almacenamiento en memoria seguro.',
    },
    {
      name: 'SESSION_SECRET',
      scope: 'secret',
      configured: cfg.sessionSecretConfigured,
      requiredForCurrentMode: false,
      note: 'Opcional. Si no está definida, genera una clave aleatoria segura en memoria.',
    },
    {
      name: 'ADMIN_BOOTSTRAP_EMAIL',
      scope: 'secret',
      configured: cfg.adminBootstrapEmailConfigured,
      requiredForCurrentMode: false,
      note: 'Opcional. Correo del SUPER_ADMIN inicial.',
    },
    {
      name: 'ADMIN_BOOTSTRAP_PASSWORD',
      scope: 'secret',
      configured: cfg.adminBootstrapPasswordConfigured,
      requiredForCurrentMode: false,
      note: 'Opcional. Contraseña temporal inicial del SUPER_ADMIN.',
    },
    {
      name: 'LEGAL_TERMS_VERSION',
      scope: 'config',
      configured: Boolean(process.env.LEGAL_TERMS_VERSION?.trim()),
      requiredForCurrentMode: false,
      defaultValue: '2026-12-20',
      note: 'Versión vigente del Marco Legal Integral.',
    },
  ];
}
