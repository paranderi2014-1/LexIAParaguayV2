# ESTADO REAL Y GUÍA DE DESPLIEGUE — LexIAParaguay

Documento técnico de entrega verificable que describe con transparencia el estado real del sistema tras la implementación integral de seguridad, **`SUPER_ADMIN` único de plataforma**, **Marco Legal Integral**, persistencia multi-tenant, configuración dual de IA (**Gemini API** o **Ollama local**), OCR documental, almacenamiento de objetos opcional y auditoría automatizada.

> **Seguridad de credenciales**: Nunca pegues contraseñas, `SESSION_SECRET`, `DATABASE_URL` ni `GEMINI_API_KEY` en chats, código fuente, frontend ni capturas de pantalla. Configúralas exclusivamente como variables secretas en el panel de despliegue del servidor.

---

## 1. Diagnóstico Inicial vs. Estado Final

| Área | Estado inicial detectado | Estado final implementado en código |
|---|---|---|
| **Persistencia y sesiones** | Dependencia de `localStorage` y cabecera manipulable `x-lexia-workspace-id`. | Esquema PostgreSQL multi-tenant con Row Level Security (`migrations/001..004`), sesiones `HttpOnly` (`lexia_sid`, `Secure` en producción), hashing `scrypt`, protección CSRF (`x-lexia-csrf`), RBAC y rechazo `403 TENANT_ISOLATION_VIOLATION` ante cualquier header ajeno. |
| **Gobernanza `SUPER_ADMIN`** | Rol `admin` de estudio mezclado con vistas y endpoints globales (`/audit`, agentes, automatizaciones, configuración). | Separación estricta de `platform_role` (`'USER' \| 'SUPER_ADMIN'`) respecto del rol `admin` de tenant. Bootstrap idempotente desde `ADMIN_BOOTSTRAP_EMAIL` y `ADMIN_BOOTSTRAP_PASSWORD`, cambio obligatorio de clave temporal (`ADMIN_FORCE_PASSWORD_CHANGE=true`), rotación con `ADMIN_BOOTSTRAP_RESET=true`, protección del último `SUPER_ADMIN` (`409 LAST_SUPER_ADMIN`), ocultamiento total en sidebar/footer y bloqueo `401`/`403` + auditoría en servidor para todos los endpoints y alias. |
| **Marco Legal Integral** | Avisos resumidos en modal sin registro auditable de aceptación. | Copia íntegra sin alterar en `content/legal/marco-legal-integral.md` (SHA-256 `e26497e7bc2eea06d460026006a79dfccb0a45e89d85497867463f8f9ab5962b`), rutas públicas `/legal`, `/privacidad`, `/aviso-ia` y `/terminos` con render seguro React JSX (sin `dangerouslySetInnerHTML`), checkbox desmarcado obligatorio en registro con validación en servidor y transacción `legal_acceptances` (migración `004`), modal de re-aceptación ante nueva versión y banner permanente de Aviso de IA en el Chat. |
| **Variables de entorno y validación** | Alias inconsistentes y advertencias cruzadas entre Ollama/Gemini. | `server/envConfig.ts` con soporte de alias (`AI_DISABLE_EXTERNAL_AI`/`AI_DISABLE_EXTERNAL`, `RATE_LIMIT_AI_PER_MINUTE`/`RATE_LIMIT_AI_PER_MIN`, `RATE_LIMIT_API_PER_MINUTE`/`RATE_LIMIT_API_PER_MIN`), validación condicional (`AI_PROVIDER=gemini` NO exige `OLLAMA_*` ni `TESSDATA_PREFIX`) y defaults seguros para Cloud Run/VPS. |
| **OCR e ingesta documental** | Almacenamiento local sin abstracción de objetos ni fallback WASM unificado. | `server/objectStorage.ts` (S3/R2/Supabase/GCS con firma SigV4 y URLs firmadas temporales + verificación de propiedad por tenant, con fallback explícito `local_ephemeral` advertido) y `server/ocrService.ts` (`pdf-parse` v2 + `tesseract_cli` + fallback `tesseract_wasm` con reporte de `ocrMethod`). |

---

## 2. Tabla de Variables de Entorno

| Variable (y alias compatible) | Tipo | Secreto | Valor recomendado en AI Studio / Cloud Run | Valor recomendado en VPS / Ollama local |
|---|---|---|---|---|
| `PORT` | Configuración | No | Asignado por la plataforma (`8080` o `3000`) | `3000` |
| `NODE_ENV` | Configuración | No | `production` | `production` |
| `APP_URL` | Configuración | No | `https://www.lexiapy.com` (o URL de Cloud Run) | `https://www.lexiapy.com` |
| `ALLOWED_ORIGIN` | Configuración | No | `https://lexiapy.com,https://www.lexiapy.com` | `https://lexiapy.com,https://www.lexiapy.com` |
| `DATABASE_URL` | Secreto | **Sí** | URL *pooled* PostgreSQL (Neon / Supabase) con `sslmode=require` | `postgresql://lexia:CLAVE@127.0.0.1:5432/lexiaparaguay` |
| `DATABASE_SSL` | Configuración | No | `true` (o automático por `sslmode=require`) | `false` (local) / `true` (remoto) |
| `PG_POOL_MAX` | Configuración | No | `5` | `5`–`15` |
| `ALLOW_INSECURE_DEV_STORE` | Configuración | No | `false` (obligatorio en producción) | `false` (obligatorio en producción) |
| `SESSION_SECRET` | Secreto | **Sí** | Cadena aleatoria ≥ 32 bytes hex | Cadena aleatoria ≥ 32 bytes hex |
| `SESSION_TTL_HOURS` | Configuración | No | `12` | `12` |
| `SESSION_COOKIE_SAMESITE` | Configuración | No | `lax` (`none` solo si HTTPS cross-site) | `lax` |
| `ADMIN_BOOTSTRAP_EMAIL` | Secreto/Admin | **Sí** | `abgparanderi1@gmail.com` | `abgparanderi1@gmail.com` |
| `ADMIN_BOOTSTRAP_PASSWORD` | Secreto | **Sí** | Contraseña temporal fuerte (solo en panel de secretos) | Contraseña temporal fuerte (solo en `.env`) |
| `ADMIN_FORCE_PASSWORD_CHANGE` | Configuración | No | `true` | `true` |
| `ADMIN_BOOTSTRAP_RESET` | Configuración | No | `false` (cambiar a `true` solo para rotar clave en arranque y luego volver a `false`) | `false` |
| `LEGAL_TERMS_VERSION` | Configuración | No | `2026-12-20` | `2026-12-20` |
| `AI_PROVIDER` | Configuración | No | `gemini` | `ollama` |
| `AI_DISABLE_EXTERNAL_AI` (`AI_DISABLE_EXTERNAL`) | Configuración | No | `false` | `true` |
| `GEMINI_API_KEY` | Secreto | **Sí** | Clave servidor (no requerida si usas `ollama`) | Vacía si `AI_PROVIDER=ollama` |
| `OLLAMA_BASE_URL` | Configuración | No | No requerida si `AI_PROVIDER=gemini` | `http://127.0.0.1:11434` |
| `OLLAMA_MODEL` / `OLLAMA_RESEARCH_MODEL` / `OLLAMA_EMBED_MODEL` | Configuración | No | No requeridas si `AI_PROVIDER=gemini` | `qwen2.5:7b-instruct` / `qwen2.5:14b-instruct` / `nomic-embed-text` |
| `AI_MAX_CONCURRENCY` | Configuración | No | `2` | `2`–`3` |
| `AI_TIMEOUT_MS` | Configuración | No | `60000` | `60000` |
| `PRIVATE_STORAGE_DIR` | Configuración | No | `./storage/private_docs` *(efímero en Cloud Run)* | `./storage/private_docs` (volumen persistente) |
| `OBJECT_STORAGE_ENDPOINT` / `BUCKET` / `REGION` | Configuración | No | Endpoint S3/R2/Supabase/GCS recomendado para persistencia | Opcional si usas volumen en disco |
| `OBJECT_STORAGE_ACCESS_KEY_ID` / `OBJECT_STORAGE_SECRET_ACCESS_KEY` | Secreto | **Sí** | Credenciales del bucket S3 compatible | Opcional si usas volumen en disco |
| `OBJECT_STORAGE_FORCE_PATH_STYLE` | Configuración | No | `true` (para R2/MinIO/Supabase) | `true` |
| `MAX_UPLOAD_BYTES` | Configuración | No | `10485760` (10 MB) | `10485760` (10 MB) |
| `OCR_LANGS` | Configuración | No | `spa+eng` | `spa+eng` |
| `TESSDATA_PREFIX` | Configuración | No | No requerida (usa Tesseract WASM fallback o CLI del `Dockerfile`) | Opcional en Linux sin salida a internet |
| `RATE_LIMIT_AI_PER_MINUTE` (`RATE_LIMIT_AI_PER_MIN`) | Configuración | No | `10` | `10`–`25` |
| `RATE_LIMIT_API_PER_MINUTE` (`RATE_LIMIT_API_PER_MIN`) | Configuración | No | `120` | `120` |
| `VITE_API_URL` | Pública (build) | No | `/api` | `/api` |

---

## 3. Migración `004` y Bootstrap del Único `SUPER_ADMIN`

Las migraciones en `/migrations` deben ejecutarse en orden antes de recibir tráfico de producción:

1. `001_initial_auth_and_tenants.up.sql`
2. `002_domain_persistence.up.sql`
3. `003_pgvector_optional.up.sql`
4. **`004_super_admin_and_legal.up.sql`**:
   - Agrega columnas `platform_role` (`'USER' | 'SUPER_ADMIN'`), `must_change_password`, `terms_version_accepted`, `terms_accepted_at` y `privacy_accepted_at` a `users`.
   - Crea la tabla `legal_acceptances` (registro auditable con `terms_version`, `document_sha256`, `ip_hash`, `user_agent`, `source`, `accepted_at`).
   - Crea la tabla `platform_audit_logs` (registro de bootstrap, logins, cambios de clave, accesos denegados `403`, cambios de `platform_role` y consultas a `/audit`).

Comandos en servidor con PostgreSQL real:

```bash
# Aplicar todas las migraciones pendientes (001 a 004)
npm run migrate

# Ejecutar bootstrap idempotente del SUPER_ADMIN (lee ADMIN_BOOTSTRAP_EMAIL y ADMIN_BOOTSTRAP_PASSWORD del entorno)
npm run create-admin

# Revertir únicamente la última migración si fuese necesario
npm run migrate:down
```

Comportamiento de seguridad del bootstrap:
- También corre automáticamente al iniciar `server.ts` / `server.js` si están definidas `ADMIN_BOOTSTRAP_EMAIL` y `ADMIN_BOOTSTRAP_PASSWORD`.
- Es **idempotente**: no duplica el usuario ni sobrescribe la contraseña si ya existe, salvo que `ADMIN_BOOTSTRAP_RESET="true"`.
- Con `ADMIN_FORCE_PASSWORD_CHANGE="true"`, el primer login obliga a definir una nueva contraseña y revoca todas las sesiones previas (`must_change_password = false` tras el cambio).
- Nunca imprime ni registra la contraseña en logs.

---

## 4. Guía Paso a Paso desde el Teléfono Móvil (AI Studio / Cloud Run)

1. **Abrir el proyecto en Google AI Studio** desde el navegador del teléfono (activar "Sitio de escritorio" si un menú queda oculto).
2. **Ir a Configuración / Variables de entorno (o Secretos)** del servicio antes de publicar.
3. **Cargar únicamente en el panel privado de secretos**:
   - `DATABASE_URL` (cadena *pooled* de Neon o Supabase con `sslmode=require`).
   - `SESSION_SECRET` (cadena aleatoria nueva de al menos 32 caracteres).
   - `GEMINI_API_KEY` (si usas `AI_PROVIDER=gemini`).
   - `ADMIN_BOOTSTRAP_EMAIL` (`abgparanderi1@gmail.com`).
   - `ADMIN_BOOTSTRAP_PASSWORD` (contraseña temporal única; cámbiala al iniciar sesión).
   - Opcional para archivos persistentes: `OBJECT_STORAGE_ENDPOINT`, `OBJECT_STORAGE_BUCKET`, `OBJECT_STORAGE_ACCESS_KEY_ID`, `OBJECT_STORAGE_SECRET_ACCESS_KEY`.
4. **Cargar variables de configuración**:
   - `NODE_ENV=production`, `ALLOW_INSECURE_DEV_STORE=false`, `AI_PROVIDER=gemini`, `AI_DISABLE_EXTERNAL_AI=false`, `ADMIN_FORCE_PASSWORD_CHANGE=true`, `ADMIN_BOOTSTRAP_RESET=false`, `ALLOWED_ORIGIN=https://lexiapy.com,https://www.lexiapy.com`, `LEGAL_TERMS_VERSION=2026-12-20`, `VITE_API_URL=/api`.
5. **Ejecutar la migración `004` en la base de datos** (desde consola Cloud Shell / SQL editor de Neon o Supabase pegando los archivos `migrations/001..004_*.up.sql` en orden).
6. **Pulsar Publicar / Republicar** en AI Studio y esperar a que la revisión quede en estado saludable.
7. **Comprobar en el navegador del móvil**:
   - `/api/health` y `/api/ready` (`200`, sin valores secretos).
   - `/legal`, `/privacidad`, `/aviso-ia` y `/terminos` visibles sin iniciar sesión.
   - Iniciar sesión con el correo `SUPER_ADMIN`, completar el cambio obligatorio de contraseña y verificar que el menú **Automatización y Control** y **Seguridad e Integraciones** aparezcan únicamente para esa cuenta.
8. **Después del primer cambio de clave**: si activaste `ADMIN_BOOTSTRAP_RESET=true` para una rotación, vuelve a dejarlo en `false`.

---

## 5. Inconsistencias Detectadas en el Marco Legal Integral (Sin Modificar el Texto Original)

El archivo `/content/legal/marco-legal-integral.md` fue incorporado **íntegramente y sin ediciones** (SHA-256 `e26497e7bc2eea06d460026006a79dfccb0a45e89d85497867463f8f9ab5962b`). Se informan estas inconsistencias detectadas para revisión jurídica del titular:

1. **Referencia a plataforma y URL anterior (Base44)**: el documento menciona **Base44** y la URL `https://asistente-juridico-paraguayo-lexiapy.base44.app/` (Secciones I, IV.3, Anexo A y Anexo D), mientras que la arquitectura actual corre sobre Express/Node.js + AI Studio / Cloud Run / VPS + PostgreSQL.
2. **Anexo A (Subencargados)**: no refleja todavía los proveedores concretos elegidos para el despliegue real (Google AI Studio / Cloud Run / Gemini API, Neon o Supabase PostgreSQL, bucket S3/R2/GCS/Supabase Storage, u Ollama autogestionado).
3. **Anexo C (Planes y Tarifas)**: conserva campos sin completar (`[Completar límite mensual]`, `[Gs. XXX.XXX / mes]`, etc.). En la interfaz actual se indica explícitamente *"Planes pagos aún no activos"* sin inventar precios ni límites.
4. **Anexo D (Inicio de sesión)**: menciona un botón *"Continuar con Google"*, pero la autenticación actual opera únicamente con correo y contraseña (`scrypt` + cookies `HttpOnly` `lexia_sid` + CSRF).

---

## 6. Inventario Real de Agentes y Transparencia Técnica

El catálogo canónico (`server/agentsRegistry.ts`, expuesto únicamente a `SUPER_ADMIN` en `GET /api/agents/governance`) clasifica los **54 roles especializados** en estados verificables en vivo (`operativo_verificado`, `parcial`, `bloqueado_por_dependencia`) sin declarar certificaciones ficticias.

---

## 7. Verificaciones Externas Pendientes en el Host Destino

Las siguientes verificaciones requieren infraestructura externa real no disponible dentro del entorno aislado de AI Studio:

1. Ejecución de `npm run migrate` (incluyendo **`004_super_admin_and_legal.up.sql`**) y `npm run migrate:down` contra una instancia activa de **PostgreSQL 15+** (Neon, Supabase o VPS), verificando RLS y `pgvector` si se activa.
2. Carga y descarga real de archivos contra un bucket **S3 / R2 / Supabase Storage / GCS** configurado mediante `OBJECT_STORAGE_*`.
3. Inferencia y `npm run benchmark:ai` contra un daemon real de **Ollama** (`ollama serve` con `qwen2.5:7b-instruct` y `nomic-embed-text`), si se opta por modo local.
4. OCR sobre PDFs escaneados sin capa de texto con binarios del sistema `tesseract-ocr-spa` y `poppler-utils` en el contenedor/servidor destino.
5. Prueba en caliente de `scripts/backup.sh` y `scripts/restore.sh` contra PostgreSQL real (`pg_dump`/`pg_restore`).
