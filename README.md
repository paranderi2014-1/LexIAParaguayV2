# LexIAParaguay — Plataforma LegalTech Multi-Tenant

Plataforma jurídica integral diseñada para abogados, estudios jurídicos, departamentos legales e instituciones de la República del Paraguay. Opera con autenticación propia (`scrypt`, cookies `HttpOnly` `lexia_sid`, protección CSRF `x-lexia-csrf`), aislamiento multi-tenant PostgreSQL + Row Level Security, soporte dual de IA (**Gemini API** o **Ollama local**), OCR documental (`pdf-parse` v2 + Tesseract CLI / WASM fallback), almacenamiento privado (compatible con S3 o disco local efímero advertido), Marco Legal Integral público y rol global único **`SUPER_ADMIN`**.

---

## Características Principales

- **Asistencia Jurídica Paraguaya (14 fueros)** con streaming SSE en tiempo real, banner permanente de aviso legal de IA, perfiles normativos `PY-1..PY-10` y verificación post-respuesta antialucinación (`verifyLegalResponse`) con remisión obligatoria a `bacn.gov.py`, `gacetaoficial.gov.py`, `pj.gov.py` y `csj.gov.py`.
- **Seguridad y `SUPER_ADMIN` Único de Plataforma**: separación estricta entre `platform_role` (`SUPER_ADMIN` | `USER`) y el rol `admin` de un estudio/tenant. Los módulos `agentes`, `automatizaciones`, `configuracion` y `audit` (y todos sus endpoints/alias) están ocultos en UI y bloqueados en servidor para cualquier usuario que no sea `SUPER_ADMIN`.
- **Marco Legal Integral Íntegro y Trazable**: documento oficial completo publicado en `/legal`, `/privacidad`, `/aviso-ia` y `/terminos` con índice navegable y huella SHA-256 (`content/legal/marco-legal-integral.md`). Aceptación obligatoria y sin premarcar en el registro (`legal_acceptances`, migración `004`) y re-aceptación automática si cambia `LEGAL_TERMS_VERSION`.
- **Ingesta Documental y OCR**: extracción nativa de PDF (`pdf-parse` v2), OCR en castellano/inglés (`OCR_LANGS=spa+eng`) con Tesseract CLI o fallback WASM (`tesseract.js`), huella criptográfica **SHA-256**, almacenamiento S3/R2/Supabase/GCS opcional con URLs firmadas temporales y advertencia explícita cuando opera en disco local efímero.
- **Calculadoras y Gestión Forense**: cómputo de plazos CPC 2026 con exclusión de feria y feriados judiciales (`FERIADOS_PARAGUAY_2026`), liquidación laboral en Guaraníes (`Gs.`), redactor con marcadores `[COMPLETAR: ...]`, compuerta de aprobación humana (`#157`) y bitácora auditable (`#158`).

---

## Inicio Rápido en Servidor Propio

```bash
# 1. Instalar dependencias
npm install

# 2. Copiar variables de entorno (NO subir .env ni pegar secretos en chats)
cp .env.example .env

# 3. Aplicar migraciones PostgreSQL (001 a 004)
npm run migrate

# 4. Crear o verificar el único SUPER_ADMIN desde variables de entorno
# Define ADMIN_BOOTSTRAP_EMAIL y ADMIN_BOOTSTRAP_PASSWORD en .env antes de ejecutar:
npm run create-admin

# 5. (Opcional si usas IA local) Descargar modelos gratuitos en Ollama
ollama pull qwen2.5:7b-instruct
ollama pull nomic-embed-text

# 6. Ejecutar pruebas automáticas, validación de tipos y compilación de producción
npm test
npm run lint
npm run build
npm start
```

Para la tabla completa de variables de entorno (secretas vs. configuración/públicas), valores para **AI Studio / Cloud Run** vs. **VPS / Ollama**, pasos de migración `004`, guía desde el teléfono móvil, inconsistencias legales detectadas y verificaciones externas pendientes, consulta **[`ESTADO_REAL_Y_GUIA_DE_DESPLIEGUE.md`](./ESTADO_REAL_Y_GUIA_DE_DESPLIEGUE.md)**.
