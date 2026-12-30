import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import { db, type DbSession, type DbTenant, type DbUser, type TenantRole } from './db';
import { getAllowedOrigins, getSessionCookieSameSite, getSessionTtlHours } from './envConfig';
import { LEGAL_TERMS_VERSION } from './legalConfig';

export const SESSION_COOKIE_NAME = 'lexia_sid';

// Secreto de sesión: nunca usa un literal fijo en código; en desarrollo sin SESSION_SECRET usa clave aleatoria en memoria por arranque.
const runtimeRandomSecret = crypto.randomBytes(32).toString('hex');

function getSessionSecret(): string {
  return process.env.SESSION_SECRET?.trim() || runtimeRandomSecret;
}

export function isSessionSecretConfigured(): boolean {
  return Boolean(process.env.SESSION_SECRET?.trim() && process.env.SESSION_SECRET.trim().length >= 24);
}

export interface AuthContext {
  session: DbSession;
  user: DbUser;
  tenant: DbTenant;
  role: TenantRole;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      auth?: AuthContext | null;
    }
  }
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = await new Promise<Buffer>((resolve, reject) => {
    crypto.scrypt(password, salt, 64, { N: 16384, r: 8, p: 1 }, (err, key) => {
      if (err) reject(err);
      else resolve(key);
    });
  });
  return `scrypt:16384:8:1:${salt}:${derived.toString('hex')}`;
}

const DUMMY_HASH_SALT = '00112233445566778899aabbccddeeff';
const DUMMY_HASH_HEX = crypto.scryptSync('dummy-verification-timing-pad', DUMMY_HASH_SALT, 64).toString('hex');

export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  const parts = storedHash.split(':');
  if (parts.length !== 6 || parts[0] !== 'scrypt') {
    return false;
  }
  const N = Number(parts[1]) || 16384;
  const r = Number(parts[2]) || 8;
  const p = Number(parts[3]) || 1;
  const salt = parts[4];
  const expectedBuf = Buffer.from(parts[5], 'hex');
  const derived = await new Promise<Buffer>((resolve, reject) => {
    crypto.scrypt(password, salt, expectedBuf.length, { N, r, p }, (err, key) => {
      if (err) reject(err);
      else resolve(key);
    });
  });
  return crypto.timingSafeEqual(derived, expectedBuf);
}

export async function verifyDummyPasswordTiming(password: string): Promise<void> {
  await verifyPassword(password, `scrypt:16384:8:1:${DUMMY_HASH_SALT}:${DUMMY_HASH_HEX}`);
}

export function hashSessionToken(rawToken: string): string {
  return crypto.createHmac('sha256', getSessionSecret()).update(rawToken).digest('hex');
}

export function extractRawSessionToken(req: Request): string | null {
  const cookieToken = req.cookies?.[SESSION_COOKIE_NAME];
  if (typeof cookieToken === 'string' && cookieToken.trim().length >= 32) {
    return cookieToken.trim();
  }
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice(7).trim();
    if (bearer.length >= 32) return bearer;
  }
  return null;
}

export function hashIpAddress(ip?: string | null): string | null {
  const clean = String(ip || '').trim();
  if (!clean) return null;
  return crypto.createHmac('sha256', getSessionSecret()).update(clean).digest('hex').slice(0, 32);
}

export function resolveCookieOptions(req: Request) {
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '').toLowerCase();
  const isHttps = req.secure || forwardedProto.includes('https') || process.env.NODE_ENV === 'production';
  const sameSite = getSessionCookieSameSite();
  const secure = sameSite === 'none' ? true : isHttps;

  return {
    httpOnly: true,
    secure,
    sameSite,
    path: '/',
    maxAge: getSessionTtlHours() * 60 * 60 * 1000,
  };
}

export async function issueUserSession(
  req: Request,
  res: Response,
  params: { userId: string; tenantId: string }
): Promise<{ rawToken: string; csrfToken: string; expiresAt: string }> {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashSessionToken(rawToken);
  const csrfToken = crypto.randomBytes(24).toString('hex');
  const expiresAt = new Date(Date.now() + getSessionTtlHours() * 60 * 60 * 1000).toISOString();

  await db.createSession({
    tokenHash,
    userId: params.userId,
    tenantId: params.tenantId,
    csrfToken,
    ipAddress: req.ip || req.socket.remoteAddress || undefined,
    userAgent: String(req.headers['user-agent'] || '').slice(0, 220),
    expiresAt,
  });

  res.cookie(SESSION_COOKIE_NAME, rawToken, resolveCookieOptions(req));
  return { rawToken, csrfToken, expiresAt };
}

export function clearUserSessionCookie(req: Request, res: Response): void {
  const opts = resolveCookieOptions(req);
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: opts.httpOnly,
    secure: opts.secure,
    sameSite: opts.sameSite,
    path: '/',
  });
}

export async function attachOptionalAuth(req: Request, _res: Response, next: NextFunction) {
  try {
    const rawToken = extractRawSessionToken(req);
    if (!rawToken) {
      req.auth = null;
      return next();
    }
    const tokenHash = hashSessionToken(rawToken);
    const resolved = await db.findActiveSessionByTokenHash(tokenHash);
    req.auth = resolved
      ? {
          session: resolved.session,
          user: resolved.user,
          tenant: resolved.tenant,
          role: resolved.role,
        }
      : null;
    return next();
  } catch {
    req.auth = null;
    return next();
  }
}

function timingSafeStringMatch(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function validateOriginHeader(req: Request): boolean {
  const origin = req.headers.origin;
  if (!origin) return true;
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  try {
    const originUrl = new URL(origin);
    if (host && originUrl.host.toLowerCase() === host.toLowerCase()) {
      return true;
    }
  } catch {
    return false;
  }
  const allowedList = getAllowedOrigins();
  if (allowedList.length === 0) return false;
  return allowedList.includes(origin);
}

export function requireAuth(req: Request, res: Response, next: NextFunction) {
  if (!req.auth) {
    return res.status(401).json({
      error: 'Autenticación requerida. Inicia sesión con una cuenta válida para acceder al espacio jurídico.',
      code: 'AUTHENTICATION_REQUIRED',
    });
  }

  // Defensa estricta anti-suplantación: jamás aceptar x-lexia-workspace-id de otro tenant
  const claimedHeader = String(req.headers['x-lexia-workspace-id'] || '').trim();
  if (
    claimedHeader &&
    claimedHeader !== 'default' &&
    claimedHeader !== req.auth.tenant.id
  ) {
    return res.status(403).json({
      error: 'Acceso denegado: el identificador de espacio de trabajo solicitado no pertenece a la sesión autenticada.',
      code: 'TENANT_ISOLATION_VIOLATION',
    });
  }

  return next();
}

export function csrfGuard(req: Request, res: Response, next: NextFunction) {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return next();
  }
  if (!req.auth) {
    return res.status(401).json({
      error: 'Sesión autenticada requerida.',
      code: 'AUTHENTICATION_REQUIRED',
    });
  }

  if (!validateOriginHeader(req)) {
    return res.status(403).json({
      error: 'Origen de solicitud no autorizado por política CSRF.',
      code: 'CSRF_ORIGIN_REJECTED',
    });
  }

  const csrfHeader = String(req.headers['x-lexia-csrf'] || '').trim();
  if (!csrfHeader || !timingSafeStringMatch(csrfHeader, req.auth.session.csrfToken)) {
    return res.status(403).json({
      error: 'Token CSRF inválido o ausente (x-lexia-csrf). Recarga tu sesión e intenta nuevamente.',
      code: 'CSRF_TOKEN_INVALID',
    });
  }

  return next();
}

export function requireRole(allowedRoles: TenantRole[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.auth) {
      return res.status(401).json({
        error: 'Autenticación requerida.',
        code: 'AUTHENTICATION_REQUIRED',
      });
    }
    if (!allowedRoles.includes(req.auth.role)) {
      return res.status(403).json({
        error: `Permiso insuficiente para esta acción. Rol actual: ${req.auth.role}.`,
        code: 'FORBIDDEN_ROLE',
      });
    }
    return next();
  };
}

export function requirePasswordChanged(req: Request, res: Response, next: NextFunction) {
  if (!req.auth) {
    return res.status(401).json({
      error: 'Autenticación requerida.',
      code: 'AUTHENTICATION_REQUIRED',
    });
  }
  if (req.auth.user.mustChangePassword) {
    return res.status(403).json({
      error: 'Debes cambiar tu contraseña temporal antes de utilizar los módulos de la plataforma.',
      code: 'PASSWORD_CHANGE_REQUIRED',
    });
  }
  return next();
}

export function requireTermsAccepted(req: Request, res: Response, next: NextFunction) {
  if (!req.auth) {
    return res.status(401).json({
      error: 'Autenticación requerida.',
      code: 'AUTHENTICATION_REQUIRED',
    });
  }
  // No bloquear al SUPER_ADMIN inicial con cambio de clave pendiente antes de su pantalla de cambio de clave
  if (req.auth.user.mustChangePassword) {
    return res.status(403).json({
      error: 'Debes cambiar tu contraseña temporal antes de utilizar los módulos de la plataforma.',
      code: 'PASSWORD_CHANGE_REQUIRED',
    });
  }
  if (
    !req.auth.user.termsAccepted ||
    req.auth.user.termsVersion !== LEGAL_TERMS_VERSION
  ) {
    return res.status(403).json({
      error: `Debes aceptar la versión vigente del Marco Legal Integral (${LEGAL_TERMS_VERSION}) para continuar.`,
      code: 'TERMS_REACCEPTANCE_REQUIRED',
      requiredTermsVersion: LEGAL_TERMS_VERSION,
    });
  }
  return next();
}

export async function requireSuperAdmin(req: Request, res: Response, next: NextFunction) {
  if (!req.auth) {
    return res.status(401).json({
      error: 'Autenticación requerida para acceder a módulos restringidos de plataforma.',
      code: 'AUTHENTICATION_REQUIRED',
    });
  }
  if (req.auth.user.platformRole !== 'SUPER_ADMIN') {
    await db
      .insertPlatformAuditLog({
        actorUserId: req.auth.user.id,
        actorEmail: req.auth.user.email,
        action: 'Intento denegado de acceso a módulo SUPER_ADMIN',
        category: 'acceso_denegado',
        targetPath: req.originalUrl,
        statusCode: 403,
        ipHash: hashIpAddress(req.ip || req.socket.remoteAddress),
        summary: `Usuario con rol de tenant "${req.auth.role}" y rol de plataforma "${req.auth.user.platformRole}" intentó acceder a ${req.method} ${req.originalUrl}.`,
      })
      .catch(() => {});
    return res.status(403).json({
      error: 'Acceso restringido exclusivamente al administrador global de plataforma (SUPER_ADMIN).',
      code: 'FORBIDDEN_SUPER_ADMIN_ONLY',
    });
  }
  if (req.auth.user.mustChangePassword) {
    return res.status(403).json({
      error: 'Debes cambiar tu contraseña temporal antes de acceder a módulos administrativos.',
      code: 'PASSWORD_CHANGE_REQUIRED',
    });
  }
  return next();
}

export async function runSuperAdminBootstrap(): Promise<{
  status: 'skipped' | 'created' | 'promoted' | 'reset_and_promoted' | 'unchanged' | 'error';
  detail: string;
}> {
  const email = (process.env.ADMIN_BOOTSTRAP_EMAIL || '').trim().toLowerCase();
  const password = process.env.ADMIN_BOOTSTRAP_PASSWORD || '';
  const forcePasswordChange = process.env.ADMIN_FORCE_PASSWORD_CHANGE === 'true';
  const resetPassword = process.env.ADMIN_BOOTSTRAP_RESET === 'true';

  if (!email) {
    return { status: 'skipped', detail: 'ADMIN_BOOTSTRAP_EMAIL no configurada.' };
  }
  if (!email.includes('@')) {
    return { status: 'error', detail: 'ADMIN_BOOTSTRAP_EMAIL inválida.' };
  }

  try {
    const existing = await db.findUserByEmail(email);
    const shouldHashPassword = Boolean(password && (!existing || resetPassword));

    if (!existing && !password) {
      return {
        status: 'skipped',
        detail: 'ADMIN_BOOTSTRAP_EMAIL definida sin ADMIN_BOOTSTRAP_PASSWORD para alta inicial.',
      };
    }

    const passwordHash = shouldHashPassword ? await hashPassword(password) : undefined;
    const outcome = await db.bootstrapSuperAdmin({
      email,
      fullName: (process.env.ADMIN_BOOTSTRAP_NAME || 'Abg. Cristhian Paranderi').trim(),
      organizationName: (process.env.ADMIN_BOOTSTRAP_ORG || 'LexIAParaguay Administración').trim(),
      passwordHash,
      forcePasswordChange,
      resetPassword,
    });

    if (outcome.action !== 'unchanged') {
      await db
        .insertPlatformAuditLog({
          actorUserId: outcome.user.id,
          actorEmail: outcome.user.email,
          action: `Bootstrap SUPER_ADMIN (${outcome.action})`,
          category: 'bootstrap_super_admin',
          targetUserId: outcome.user.id,
          statusCode: 200,
          summary: `Cuenta SUPER_ADMIN procesada idempotentemente (${outcome.action}). Cambio obligatorio de contraseña: ${outcome.user.mustChangePassword ? 'sí' : 'no'}.`,
        })
        .catch(() => {});
    }

    return {
      status: outcome.action,
      detail: `SUPER_ADMIN ${outcome.action} para ${outcome.user.email}.`,
    };
  } catch (err) {
    return {
      status: 'error',
      detail: err instanceof Error ? err.message : 'Error ejecutando bootstrap SUPER_ADMIN.',
    };
  }
}

export function serializePublicSession(auth: AuthContext) {
  const isSuperAdmin = auth.user.platformRole === 'SUPER_ADMIN';
  const permissions = isSuperAdmin ? ['platform:admin'] : [];
  const termsUpToDate =
    Boolean(auth.user.termsAccepted) && auth.user.termsVersion === LEGAL_TERMS_VERSION;

  return {
    authenticated: true,
    user: {
      id: auth.user.id,
      email: auth.user.email,
      nombre: auth.user.fullName,
      matricula: auth.user.matricula || 'Sin matrícula registrada',
      role: auth.role,
      platformRole: auth.user.platformRole,
      permissions,
      mustChangePassword: auth.user.mustChangePassword,
      passwordChangedAt: auth.user.passwordChangedAt,
      termsAccepted: auth.user.termsAccepted,
      termsVersion: auth.user.termsVersion,
      termsAcceptedAt: auth.user.termsAcceptedAt,
      termsUpToDate,
      requiredTermsVersion: LEGAL_TERMS_VERSION,
    },
    tenant: {
      id: auth.tenant.id,
      name: auth.tenant.name,
      slug: auth.tenant.slug,
      plan: auth.tenant.plan,
    },
    platformRole: auth.user.platformRole,
    permissions,
    mustChangePassword: auth.user.mustChangePassword,
    termsUpToDate,
    requiredTermsVersion: LEGAL_TERMS_VERSION,
    csrfToken: auth.session.csrfToken,
    expiresAt: auth.session.expiresAt,
  };
}
