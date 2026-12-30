import React, { useState } from 'react';
import { Lock, ShieldCheck } from 'lucide-react';
import { OFFICIAL_LOGOS } from '../data/institutionalContent';
import { useParaguayClock } from './ContactRealtimeSection';
import {
  authService,
  DEFAULT_LEGAL_TERMS_VERSION,
  REGISTRATION_ACCEPTANCE_TEXT,
  type AuthMeResponse,
  type PlatformRole,
  type TenantRole,
} from '../services/persistence';
import type { LegalRoutePath } from './LegalDocumentView';

export interface UserSession {
  id?: string;
  nombre: string;
  matricula: string;
  email: string;
  rol: string;
  role?: TenantRole;
  platformRole?: PlatformRole;
  permissions?: string[];
  mustChangePassword?: boolean;
  termsAccepted?: boolean;
  termsVersion?: string | null;
  termsAcceptedAt?: string | null;
  termsUpToDate?: boolean;
  requiredTermsVersion?: string;
  tenantId?: string;
  tenantName?: string;
  tenantPlan?: string;
  loginTimestamp?: string;
}

export function formatRoleLabel(role?: TenantRole): string {
  switch (role) {
    case 'owner':
      return 'Titular de Estudio (Owner)';
    case 'admin':
      return 'Administrador del Estudio';
    case 'abogado':
      return 'Abogado Matriculado';
    case 'asistente':
      return 'Asistente Jurídico';
    case 'lectura':
      return 'Solo Lectura';
    default:
      return 'Abogado Matriculado';
  }
}

export function mapAuthResponseToUserSession(res: AuthMeResponse): UserSession | null {
  if (!res.authenticated || !res.user || !res.tenant) return null;
  const platformRole = res.platformRole || res.user.platformRole || 'USER';
  const permissions = res.permissions || res.user.permissions || (platformRole === 'SUPER_ADMIN' ? ['platform:admin'] : []);
  const requiredTermsVersion = res.requiredTermsVersion || res.user.requiredTermsVersion || DEFAULT_LEGAL_TERMS_VERSION;
  const termsUpToDate =
    res.termsUpToDate ?? res.user.termsUpToDate ?? (Boolean(res.user.termsAccepted) && res.user.termsVersion === requiredTermsVersion);
  return {
    id: res.user.id,
    nombre: res.user.nombre,
    matricula: res.user.matricula || 'Sin matrícula registrada',
    email: res.user.email,
    rol: formatRoleLabel(res.user.role),
    role: res.user.role,
    platformRole,
    permissions,
    mustChangePassword: Boolean(res.mustChangePassword ?? res.user.mustChangePassword),
    termsAccepted: Boolean(res.user.termsAccepted),
    termsVersion: res.user.termsVersion || null,
    termsAcceptedAt: res.user.termsAcceptedAt || null,
    termsUpToDate,
    requiredTermsVersion,
    tenantId: res.tenant.id,
    tenantName: res.tenant.name,
    tenantPlan: res.tenant.plan,
    loginTimestamp: new Date().toLocaleString('es-PY'),
  };
}

interface AuthModalProps {
  theme?: 'light' | 'dark';
  onLoginSuccess: (user: UserSession) => void;
  onOpenLegalRoute?: (path: LegalRoutePath) => void;
  onClose?: () => void;
}

export const AccesoUsuarioModal: React.FC<AuthModalProps> = ({
  onLoginSuccess,
  onOpenLegalRoute,
  onClose,
}) => {
  const { timeStr } = useParaguayClock();

  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [organizationName, setOrganizationName] = useState('');
  const [matricula, setMatricula] = useState('');
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  const logoSrc = OFFICIAL_LOGOS.official;

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !email.includes('@')) {
      setError('Ingresa un correo electrónico válido.');
      return;
    }
    if (!password) {
      setError('Ingresa tu contraseña.');
      return;
    }

    setIsLoading(true);
    setError('');
    try {
      const authRes = await authService.login({
        email: email.trim(),
        password,
      });
      const session = mapAuthResponseToUserSession(authRes);
      if (!session) {
        throw new Error('La sesión devuelta por el servidor no es válida.');
      }
      onLoginSuccess(session);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'No se pudo iniciar sesión.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (fullName.trim().length < 2) {
      setError('Ingresa tu nombre completo.');
      return;
    }
    if (organizationName.trim().length < 2) {
      setError('Ingresa el nombre de tu estudio jurídico u organización.');
      return;
    }
    if (!email.trim() || !email.includes('@')) {
      setError('Ingresa un correo electrónico válido.');
      return;
    }
    if (password.length < 8) {
      setError('La contraseña debe tener al menos 8 caracteres.');
      return;
    }
    if (!termsAccepted) {
      setError(
        'Debes marcar la casilla para aceptar la Política de Privacidad, el Aviso Legal de IA y los Términos y Condiciones de Uso de LexIAParaguay.'
      );
      return;
    }

    setIsLoading(true);
    setError('');
    try {
      const authRes = await authService.register({
        email: email.trim(),
        password,
        fullName: fullName.trim(),
        organizationName: organizationName.trim(),
        matricula: matricula.trim() || undefined,
        termsAccepted: true,
        termsVersion: DEFAULT_LEGAL_TERMS_VERSION,
      });
      const session = mapAuthResponseToUserSession(authRes);
      if (!session) {
        throw new Error('No se pudo inicializar la sesión del nuevo estudio.');
      }
      onLoginSuccess(session);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'No se pudo registrar la cuenta.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-md">
      <div className="relative w-full max-w-[500px] lex-card rounded-[28px] text-[var(--text)] overflow-hidden p-6 sm:p-8 max-h-[92vh] overflow-y-auto">
        <div className="flex items-center justify-between border-b border-[var(--border)] pb-4 mb-5">
          <div className="text-[11px] font-semibold tracking-wider uppercase lex-gold-text font-mono-tech flex items-center gap-1.5">
            <Lock className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Acceso Autenticado · PY</span>
          </div>

          <div className="flex items-center gap-2">
            <div className="text-[11px] font-mono-tech text-[var(--text-2)] bg-[var(--surface-2)] px-2.5 py-1 rounded-lg border border-[var(--border)]">
              {timeStr || '12:00:00'} PY
            </div>
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                aria-label="Cerrar ventana de acceso"
                className="w-9 h-9 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] hover:border-[var(--border-2)] text-[var(--text-2)] flex items-center justify-center text-sm cursor-pointer"
              >
                ✕
              </button>
            )}
          </div>
        </div>

        <div className="text-center mb-6">
          <div className="flex items-center justify-center mb-3">
            <div className="h-20 w-20 rounded-2xl overflow-hidden border border-[#D6B25E]/40 bg-[#05070F] p-1 shadow-md">
              <img
                src={logoSrc}
                alt="LexIAParaguay"
                className="h-full w-full object-contain"
              />
            </div>
          </div>
          <h2 className="font-serif-display text-2xl font-semibold text-[var(--text)] tracking-tight">
            Espacio Jurídico Multi-Tenant
          </h2>
          <p className="text-xs text-[var(--text-2)] mt-1.5 max-w-sm mx-auto leading-relaxed">
            Inicia sesión o crea la cuenta de tu estudio jurídico para aislar tus expedientes,
            documentos OCR, historial IA y revisión humana (#157).
          </p>
        </div>

        <div className="flex bg-[var(--surface-2)] p-1 rounded-2xl border border-[var(--border)] mb-5">
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setError('');
            }}
            className={`flex-1 py-2.5 rounded-xl text-xs font-semibold transition cursor-pointer ${
              mode === 'login'
                ? 'bg-[#0B1020] dark:bg-[#D6B25E] text-white dark:text-[#05070F]'
                : 'text-[var(--text-2)] hover:text-[var(--text)]'
            }`}
          >
            Iniciar Sesión
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('register');
              setError('');
            }}
            className={`flex-1 py-2.5 rounded-xl text-xs font-semibold transition cursor-pointer ${
              mode === 'register'
                ? 'bg-[#0B1020] dark:bg-[#D6B25E] text-white dark:text-[#05070F]'
                : 'text-[var(--text-2)] hover:text-[var(--text)]'
            }`}
          >
            Crear Cuenta y Estudio
          </button>
        </div>

        {error && (
          <div className="mb-4 p-3 rounded-xl bg-red-50 dark:bg-red-950/60 border border-red-300 dark:border-red-600/60 text-red-800 dark:text-red-200 text-xs leading-relaxed">
            {error}
          </div>
        )}

        {mode === 'login' && (
          <form onSubmit={handleLogin} className="space-y-3.5">
            <div>
              <label className="block text-[11px] font-semibold text-[var(--text-3)] uppercase tracking-wide mb-1">
                Correo Electrónico <span className="text-red-500">*</span>
              </label>
              <input
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="profesional@estudio.com.py"
                className="w-full h-11 px-3.5 rounded-xl bg-[var(--surface-2)] text-[var(--text)] placeholder-[var(--text-3)] border border-[var(--border)] focus:outline-none focus:border-[#2F5FFF] dark:focus:border-[#D6B25E] text-sm"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[var(--text-3)] uppercase tracking-wide mb-1">
                Contraseña <span className="text-red-500">*</span>
              </label>
              <input
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full h-11 px-3.5 rounded-xl bg-[var(--surface-2)] text-[var(--text)] placeholder-[var(--text-3)] border border-[var(--border)] focus:outline-none focus:border-[#2F5FFF] dark:focus:border-[#D6B25E] text-sm"
              />
            </div>

            <button
              type="submit"
              disabled={isLoading}
              className="w-full h-11 mt-2 rounded-xl bg-[#0B1020] dark:bg-[#D6B25E] text-white dark:text-[#05070F] hover:opacity-90 font-semibold text-sm transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {isLoading ? 'Verificando credenciales...' : 'Ingresar al Espacio Jurídico'}
            </button>
          </form>
        )}

        {mode === 'register' && (
          <form onSubmit={handleRegister} className="space-y-3.5">
            <div>
              <label className="block text-[11px] font-semibold text-[var(--text-3)] uppercase tracking-wide mb-1">
                Nombre y Apellido <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                required
                autoComplete="name"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Ej: Abg. Nombre y Apellido"
                className="w-full h-11 px-3.5 rounded-xl bg-[var(--surface-2)] text-[var(--text)] placeholder-[var(--text-3)] border border-[var(--border)] focus:outline-none focus:border-[#2F5FFF] dark:focus:border-[#D6B25E] text-sm"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-[var(--text-3)] uppercase tracking-wide mb-1">
                  Estudio / Organización <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={organizationName}
                  onChange={(e) => setOrganizationName(e.target.value)}
                  placeholder="Ej: Estudio Jurídico Asunción"
                  className="w-full h-11 px-3.5 rounded-xl bg-[var(--surface-2)] text-[var(--text)] placeholder-[var(--text-3)] border border-[var(--border)] focus:outline-none focus:border-[#2F5FFF] dark:focus:border-[#D6B25E] text-sm"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[var(--text-3)] uppercase tracking-wide mb-1">
                  Matrícula CSJ (Opcional)
                </label>
                <input
                  type="text"
                  value={matricula}
                  onChange={(e) => setMatricula(e.target.value)}
                  placeholder="N° de matrícula"
                  className="w-full h-11 px-3.5 rounded-xl bg-[var(--surface-2)] text-[var(--text)] placeholder-[var(--text-3)] border border-[var(--border)] focus:outline-none focus:border-[#2F5FFF] dark:focus:border-[#D6B25E] text-sm font-mono-tech"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[var(--text-3)] uppercase tracking-wide mb-1">
                Correo Electrónico <span className="text-red-500">*</span>
              </label>
              <input
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="profesional@estudio.com.py"
                className="w-full h-11 px-3.5 rounded-xl bg-[var(--surface-2)] text-[var(--text)] placeholder-[var(--text-3)] border border-[var(--border)] focus:outline-none focus:border-[#2F5FFF] dark:focus:border-[#D6B25E] text-sm"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[var(--text-3)] uppercase tracking-wide mb-1">
                Contraseña (mín. 8 caracteres) <span className="text-red-500">*</span>
              </label>
              <input
                type="password"
                required
                minLength={8}
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Mínimo 8 caracteres"
                className="w-full h-11 px-3.5 rounded-xl bg-[var(--surface-2)] text-[var(--text)] placeholder-[var(--text-3)] border border-[var(--border)] focus:outline-none focus:border-[#2F5FFF] dark:focus:border-[#D6B25E] text-sm"
              />
            </div>

            <label className="flex items-start gap-2.5 p-3 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] cursor-pointer text-[11px] leading-relaxed text-[var(--text-2)]">
              <input
                type="checkbox"
                checked={termsAccepted}
                onChange={(e) => setTermsAccepted(e.target.checked)}
                required
                className="mt-0.5 w-4 h-4 rounded accent-[#2F5FFF] dark:accent-[#D6B25E] shrink-0"
              />
              <span>{REGISTRATION_ACCEPTANCE_TEXT}</span>
            </label>

            <button
              type="submit"
              disabled={isLoading || !termsAccepted}
              className="w-full h-11 mt-2 rounded-xl bg-[#0B1020] dark:bg-[#D6B25E] text-white dark:text-[#05070F] hover:opacity-90 font-semibold text-sm transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-45"
            >
              {isLoading ? 'Creando cuenta y estudio...' : 'Registrar Estudio y Acceder'}
            </button>
          </form>
        )}

        <div className="mt-5 pt-4 border-t border-[var(--border)] space-y-2.5 text-center text-[11px] text-[var(--text-3)]">
          <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1">
            {(
              [
                { path: '/legal', label: 'Marco Legal' },
                { path: '/privacidad', label: 'Privacidad' },
                { path: '/aviso-ia', label: 'Aviso de IA' },
                { path: '/terminos', label: 'Términos' },
              ] as Array<{ path: LegalRoutePath; label: string }>
            ).map((item) =>
              onOpenLegalRoute ? (
                <button
                  key={item.path}
                  type="button"
                  onClick={() => onOpenLegalRoute(item.path)}
                  className="text-[#2F5FFF] dark:text-[#E7C878] hover:underline underline-offset-4 cursor-pointer"
                >
                  {item.label}
                </button>
              ) : (
                <a
                  key={item.path}
                  href={item.path}
                  className="text-[#2F5FFF] dark:text-[#E7C878] hover:underline underline-offset-4"
                >
                  {item.label}
                </a>
              )
            )}
          </div>
          <div className="leading-snug flex items-start justify-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 shrink-0 mt-0.5 lex-gold-text" aria-hidden="true" />
            <span>
              Autenticación real en servidor con hash scrypt, cookie HttpOnly firmada y protección CSRF
              por organización. Sin acceso sin credenciales.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
