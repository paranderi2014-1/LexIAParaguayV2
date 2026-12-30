import React, { useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import {
  authService,
  DEFAULT_LEGAL_TERMS_VERSION,
  REGISTRATION_ACCEPTANCE_TEXT,
} from '../services/persistence';
import { mapAuthResponseToUserSession, type UserSession } from './AccesoUsuarioModal';
import type { LegalRoutePath } from './LegalDocumentView';

interface LegalReacceptanceModalProps {
  requiredVersion?: string;
  onAccepted: (updatedSession: UserSession) => void;
  onOpenLegalRoute: (path: LegalRoutePath) => void;
  onLogout: () => void;
}

export const LegalReacceptanceModal: React.FC<LegalReacceptanceModalProps> = ({
  requiredVersion = DEFAULT_LEGAL_TERMS_VERSION,
  onAccepted,
  onOpenLegalRoute,
  onLogout,
}) => {
  const [checked, setChecked] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!checked) {
      setError('Debes marcar la casilla para aceptar la versión vigente del Marco Legal Integral.');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const res = await authService.acceptLegalTerms(requiredVersion);
      const mapped = mapAuthResponseToUserSession(res);
      if (!mapped) {
        throw new Error('No se pudo actualizar tu sesión tras la aceptación legal.');
      }
      onAccepted(mapped);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo registrar la aceptación.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="legal-reaccept-title"
      className="fixed inset-0 z-[65] bg-black/75 backdrop-blur-md flex items-center justify-center p-4"
    >
      <div className="lex-card rounded-[28px] max-w-lg w-full p-6 sm:p-7 space-y-5 text-[var(--text)]">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#0B1020] text-[#E7C878] flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <h2 id="legal-reaccept-title" className="font-serif-display text-2xl font-semibold leading-tight">
              Actualización del Marco Legal Integral
            </h2>
            <p className="text-xs text-[var(--text-2)] mt-1 leading-relaxed">
              Para continuar usando los módulos de IA y gestión documental de LexIAParaguay, revisa y acepta la versión vigente{' '}
              <span className="font-mono-tech font-semibold text-[var(--text)]">{requiredVersion}</span>.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2 text-xs">
          {(
            [
              { path: '/legal', label: 'Ver documento completo' },
              { path: '/privacidad', label: 'Privacidad' },
              { path: '/aviso-ia', label: 'Aviso de IA' },
              { path: '/terminos', label: 'Términos y Condiciones' },
            ] as Array<{ path: LegalRoutePath; label: string }>
          ).map((item) => (
            <button
              key={item.path}
              type="button"
              onClick={() => onOpenLegalRoute(item.path)}
              className="px-3 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] text-[#2F5FFF] dark:text-[#E7C878] hover:border-[var(--border-2)] font-medium cursor-pointer"
            >
              {item.label}
            </button>
          ))}
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/60 border border-red-300 dark:border-red-700 text-xs text-red-800 dark:text-red-200">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <label className="flex items-start gap-2.5 p-3.5 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] cursor-pointer text-xs leading-relaxed text-[var(--text-2)]">
            <input
              type="checkbox"
              checked={checked}
              onChange={(e) => setChecked(e.target.checked)}
              className="mt-0.5 w-4 h-4 rounded accent-[#2F5FFF] dark:accent-[#D6B25E] shrink-0"
            />
            <span>{REGISTRATION_ACCEPTANCE_TEXT}</span>
          </label>

          <div className="flex flex-col sm:flex-row gap-2">
            <button
              type="submit"
              disabled={!checked || loading}
              className="flex-1 h-11 rounded-xl bg-[#0B1020] dark:bg-[#D6B25E] text-white dark:text-[#05070F] text-sm font-semibold hover:opacity-90 transition cursor-pointer disabled:opacity-45"
            >
              {loading ? 'Registrando aceptación...' : 'Aceptar y continuar'}
            </button>
            <button
              type="button"
              onClick={onLogout}
              className="h-11 px-4 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] text-xs font-medium text-[var(--text-2)] hover:text-[var(--text)] cursor-pointer"
            >
              Cerrar sesión
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
