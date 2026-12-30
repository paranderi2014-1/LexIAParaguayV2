import React, { useState } from 'react';
import { Lock } from 'lucide-react';
import { authService, type AuthMeResponse } from '../services/persistence';
import { mapAuthResponseToUserSession, type UserSession } from './AccesoUsuarioModal';

interface ForcePasswordChangeModalProps {
  userEmail: string;
  onPasswordChanged: (updatedSession: UserSession) => void;
  onLogout: () => void;
}

export const ForcePasswordChangeModal: React.FC<ForcePasswordChangeModalProps> = ({
  userEmail,
  onPasswordChanged,
  onLogout,
}) => {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentPassword) {
      setError('Ingresa tu contraseña temporal actual.');
      return;
    }
    if (newPassword.length < 8) {
      setError('La nueva contraseña debe tener al menos 8 caracteres.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('La confirmación no coincide con la nueva contraseña.');
      return;
    }
    if (newPassword === currentPassword) {
      setError('La nueva contraseña debe ser diferente de la actual.');
      return;
    }

    setLoading(true);
    setError('');
    try {
      const res: AuthMeResponse = await authService.changePassword({
        currentPassword,
        newPassword,
      });
      const mapped = mapAuthResponseToUserSession(res);
      if (!mapped) {
        throw new Error('Contraseña actualizada. Inicia sesión nuevamente.');
      }
      onPasswordChanged(mapped);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo actualizar la contraseña.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="force-password-title"
      className="fixed inset-0 z-[70] bg-black/80 backdrop-blur-md flex items-center justify-center p-4"
    >
      <div className="lex-card rounded-[28px] max-w-md w-full p-6 sm:p-7 space-y-5 text-[var(--text)]">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#0B1020] text-[#E7C878] flex items-center justify-center shrink-0">
            <Lock className="w-5 h-5" />
          </div>
          <div>
            <h2 id="force-password-title" className="font-serif-display text-2xl font-semibold leading-tight">
              Cambio obligatorio de contraseña
            </h2>
            <p className="text-xs text-[var(--text-2)] mt-1 leading-relaxed">
              La cuenta <span className="font-semibold text-[var(--text)]">{userEmail}</span> ingresó con una contraseña temporal. Debes definir una nueva contraseña antes de continuar; las sesiones anteriores serán revocadas.
            </p>
          </div>
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/60 border border-red-300 dark:border-red-700 text-xs text-red-800 dark:text-red-200">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label className="block text-[11px] font-semibold text-[var(--text-3)] uppercase tracking-wide mb-1">
              Contraseña temporal actual
            </label>
            <input
              type="password"
              required
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="w-full h-11 px-3.5 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] text-sm text-[var(--text)] outline-none focus:border-[#2F5FFF] dark:focus:border-[#D6B25E]"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-[var(--text-3)] uppercase tracking-wide mb-1">
              Nueva contraseña (mín. 8 caracteres)
            </label>
            <input
              type="password"
              required
              minLength={8}
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full h-11 px-3.5 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] text-sm text-[var(--text)] outline-none focus:border-[#2F5FFF] dark:focus:border-[#D6B25E]"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-[var(--text-3)] uppercase tracking-wide mb-1">
              Confirmar nueva contraseña
            </label>
            <input
              type="password"
              required
              minLength={8}
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="w-full h-11 px-3.5 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] text-sm text-[var(--text)] outline-none focus:border-[#2F5FFF] dark:focus:border-[#D6B25E]"
            />
          </div>

          <div className="pt-2 flex flex-col gap-2">
            <button
              type="submit"
              disabled={loading}
              className="w-full h-11 rounded-xl bg-[#0B1020] dark:bg-[#D6B25E] text-white dark:text-[#05070F] text-sm font-semibold hover:opacity-90 transition cursor-pointer disabled:opacity-50"
            >
              {loading ? 'Actualizando contraseña...' : 'Guardar nueva contraseña y continuar'}
            </button>
            <button
              type="button"
              onClick={onLogout}
              className="w-full h-10 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] text-xs font-medium text-[var(--text-2)] hover:text-[var(--text)] cursor-pointer"
            >
              Cerrar sesión
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
