import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const LEGAL_TERMS_VERSION = (process.env.LEGAL_TERMS_VERSION || '2026-12-20').trim();

export const REGISTRATION_ACCEPTANCE_TEXT =
  'He leído y acepto la Política de Privacidad, el Aviso Legal de IA y los Términos y Condiciones de Uso de LexIAParaguay.';

export const CHAT_AI_DISCLAIMER_TEXT =
  'Aviso de IA: LexIAParaguay utiliza inteligencia artificial y puede cometer errores o citar normativa desactualizada. Sus respuestas son orientativas, no constituyen asesoramiento legal y requieren verificación obligatoria por un abogado matriculado. No ingrese datos sensibles sin anonimizar.';

export interface LegalDocumentPayload {
  version: string;
  title: string;
  sha256: string;
  byteLength: number;
  sourceFile: string;
  updatedLabel: string;
  registrationAcceptanceText: string;
  chatAiDisclaimerText: string;
  markdown: string;
}

let cachedDoc: LegalDocumentPayload | null = null;

function resolveLegalFilePath(): string {
  const candidates = [
    path.resolve(process.cwd(), 'content/legal/marco-legal-integral.md'),
    path.resolve(__dirname, '../content/legal/marco-legal-integral.md'),
    path.resolve(__dirname, 'content/legal/marco-legal-integral.md'),
    path.resolve(
      process.cwd(),
      'public/assets/aistudio/Marco_Legal_Integral_-_LexIAParaguay_e26497e7.md'
    ),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  throw new Error(
    'No se encontró content/legal/marco-legal-integral.md en el servidor.'
  );
}

export function getLegalDocument(): LegalDocumentPayload {
  if (cachedDoc && cachedDoc.version === LEGAL_TERMS_VERSION) {
    return cachedDoc;
  }
  const filePath = resolveLegalFilePath();
  const buf = fs.readFileSync(filePath);
  const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
  const markdown = buf.toString('utf8');

  cachedDoc = {
    version: LEGAL_TERMS_VERSION,
    title: 'Marco Legal Integral — LexIAParaguay',
    sha256,
    byteLength: buf.byteLength,
    sourceFile: 'content/legal/marco-legal-integral.md',
    updatedLabel: '20 de diciembre de 2026',
    registrationAcceptanceText: REGISTRATION_ACCEPTANCE_TEXT,
    chatAiDisclaimerText: CHAT_AI_DISCLAIMER_TEXT,
    markdown,
  };
  return cachedDoc;
}

export function getLegalDocumentSha256(): string {
  return getLegalDocument().sha256;
}
