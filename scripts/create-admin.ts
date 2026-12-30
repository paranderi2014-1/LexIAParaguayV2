import dotenv from 'dotenv';
import { runSuperAdminBootstrap } from '../server/auth';
import { runMigrations } from '../server/migrate';

dotenv.config();

async function main() {
  const email = (process.env.ADMIN_BOOTSTRAP_EMAIL || '').trim().toLowerCase();
  const hasPassword = Boolean(process.env.ADMIN_BOOTSTRAP_PASSWORD);

  if (!email || !email.includes('@')) {
    console.error(
      'Define ADMIN_BOOTSTRAP_EMAIL (y ADMIN_BOOTSTRAP_PASSWORD para creación o reset) en variables de entorno.'
    );
    process.exit(1);
  }

  if (process.env.DATABASE_URL?.trim()) {
    await runMigrations('up');
  } else {
    console.warn(
      'ADVERTENCIA: DATABASE_URL no está configurada. Operando sobre almacenamiento temporal en memoria.'
    );
  }

  if (!hasPassword && process.env.ADMIN_BOOTSTRAP_RESET === 'true') {
    console.error('ADMIN_BOOTSTRAP_RESET=true requiere definir ADMIN_BOOTSTRAP_PASSWORD.');
    process.exit(1);
  }

  const result = await runSuperAdminBootstrap();
  if (result.status === 'error' || result.status === 'skipped') {
    console.error(
      JSON.stringify({ ok: false, status: result.status, detail: result.detail })
    );
    process.exit(1);
  }

  // Nunca imprimir contraseñas, hashes ni tokens
  console.log(
    JSON.stringify(
      {
        ok: true,
        status: result.status,
        email,
        forcePasswordChange: process.env.ADMIN_FORCE_PASSWORD_CHANGE === 'true',
      },
      null,
      2
    )
  );
  process.exit(0);
}

main().catch((err) => {
  console.error(
    'Error en bootstrap SUPER_ADMIN:',
    err instanceof Error ? err.message : 'Error inesperado'
  );
  process.exit(1);
});
