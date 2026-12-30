import crypto from 'crypto';
import path from 'path';
import { PDFParse } from 'pdf-parse';
import { DEFAULT_MAX_UPLOAD_BYTES } from './envConfig';
import { getStorageBackendStatus } from './objectStorage';

export type OcrMethod = 'pdf_native' | 'gemini_multimodal' | 'plain_text';

export interface ExtractedPageDetail {
  pageNumber: number;
  extractionMethod: OcrMethod;
  confidence: number | null;
  textContent: string;
}

export interface LocalDocumentExtractionOutput {
  extractedText: string;
  pages: ExtractedPageDetail[];
  ocrMethod: OcrMethod;
  ocrConfidence: number | null;
  readableQuality: 'alta' | 'media' | 'parcial';
  notes: string;
  sha256: string;
  byteSize: number;
  detectedMimeType: string;
  requiresMultimodalGemini?: boolean;
}

export class DocumentUploadError extends Error {
  readonly code: string;
  readonly statusCode: number;

  constructor(message: string, code: string, statusCode = 400) {
    super(message);
    this.name = 'DocumentUploadError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

export function getMaxUploadBytes(): number {
  return DEFAULT_MAX_UPLOAD_BYTES;
}

export function detectMagicMimeType(buffer: Buffer, declaredMime?: string): string {
  if (buffer.length >= 4 && buffer.subarray(0, 4).toString('ascii') === '%PDF') {
    return 'application/pdf';
  }
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return 'image/png';
  }
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }

  const sample = buffer.subarray(0, Math.min(4096, buffer.length));
  if (
    !sample.includes(0) &&
    (declaredMime?.startsWith('text/') || declaredMime === 'application/json' || !declaredMime)
  ) {
    return declaredMime === 'application/json' ? 'application/json' : 'text/plain';
  }

  throw new DocumentUploadError(
    'Formato de archivo no permitido o cabecera binaria inválida. Solo se aceptan PDF, PNG, JPEG, WEBP y texto plano UTF-8.',
    'UNSUPPORTED_MIME',
    400
  );
}

export async function getOcrCapabilitiesHealth() {
  return {
    pdfNativeParser: 'pdf-parse v2 (en memoria)',
    multimodalGemini: 'Gemini Interactions API (PDFs escaneados e imágenes en memoria)',
    storageBackend: getStorageBackendStatus(),
    maxUploadMb: Math.round(DEFAULT_MAX_UPLOAD_BYTES / (1024 * 1024)),
    recommendedMode: 'pdf_native + gemini_multimodal',
  };
}

/**
 * Procesa documentos íntegramente en memoria (sin carpetas en disco ni Tesseract/pdftoppm).
 * Para PDFs escaneados o imágenes devuelve requiresMultimodalGemini=true para que el
 * orquestador envíe el buffer directo al flujo multimodal de Gemini.
 */
export async function extractDocumentTextLocally(params: {
  buffer: Buffer;
  fileName: string;
  declaredMime?: string;
}): Promise<LocalDocumentExtractionOutput> {
  if (params.buffer.byteLength === 0) {
    throw new DocumentUploadError('El archivo está vacío.', 'EMPTY_FILE', 400);
  }
  if (params.buffer.byteLength > DEFAULT_MAX_UPLOAD_BYTES) {
    throw new DocumentUploadError(
      `El archivo excede el límite máximo permitido de ${Math.round(DEFAULT_MAX_UPLOAD_BYTES / (1024 * 1024))} MB.`,
      'FILE_TOO_LARGE',
      413
    );
  }

  const detectedMimeType = detectMagicMimeType(params.buffer, params.declaredMime);
  const sha256 = crypto.createHash('sha256').update(params.buffer).digest('hex');
  const byteSize = params.buffer.byteLength;

  if (detectedMimeType === 'text/plain' || detectedMimeType === 'application/json') {
    const textContent = params.buffer.toString('utf8').replace(/\r\n/g, '\n').trim();
    if (!textContent) {
      throw new DocumentUploadError('El documento de texto no contiene caracteres legibles.', 'EMPTY_TEXT', 400);
    }
    return {
      extractedText: `[Página 1]\n${textContent}`,
      pages: [
        {
          pageNumber: 1,
          extractionMethod: 'plain_text',
          confidence: 1,
          textContent,
        },
      ],
      ocrMethod: 'plain_text',
      ocrConfidence: 1,
      readableQuality: 'alta',
      notes: 'Texto plano UTF-8 extraído en memoria.',
      sha256,
      byteSize,
      detectedMimeType,
    };
  }

  if (detectedMimeType === 'application/pdf') {
    let parser: PDFParse | null = null;
    try {
      parser = new PDFParse({ data: new Uint8Array(params.buffer) });
      const textRes = await parser.getText();
      const nativePages: ExtractedPageDetail[] = (textRes.pages || []).map((p) => ({
        pageNumber: p.num,
        extractionMethod: 'pdf_native',
        confidence: 0.98,
        textContent: (p.text || '').trim(),
      }));

      const totalChars = nativePages.reduce((acc, p) => acc + p.textContent.length, 0);
      const pageCount = Math.max(1, nativePages.length || textRes.total || 1);
      const avgCharsPerPage = totalChars / pageCount;

      if (avgCharsPerPage >= 35 && totalChars > 0) {
        const formatted = nativePages
          .filter((p) => p.textContent.length > 0)
          .map((p) => `[Página ${p.pageNumber}]\n${p.textContent}`)
          .join('\n\n');
        return {
          extractedText: formatted || textRes.text.trim(),
          pages: nativePages,
          ocrMethod: 'pdf_native',
          ocrConfidence: 0.98,
          readableQuality: 'alta',
          notes: `Texto digital extraído nativamente en memoria de ${pageCount} página(s) PDF.`,
          sha256,
          byteSize,
          detectedMimeType,
        };
      }

      // PDF escaneado: se delega en memoria directamente a Gemini multimodal
      return {
        extractedText: '',
        pages: [],
        ocrMethod: 'gemini_multimodal',
        ocrConfidence: null,
        readableQuality: 'parcial',
        notes: 'PDF escaneado sin capa digital: procesado mediante Gemini multimodal en memoria.',
        sha256,
        byteSize,
        detectedMimeType,
        requiresMultimodalGemini: true,
      };
    } catch (err) {
      if (err instanceof DocumentUploadError) throw err;
      const msg = err instanceof Error ? err.message : String(err || '');
      if (/password|encrypted/i.test(msg)) {
        throw new DocumentUploadError(
          'El archivo PDF está cifrado con contraseña. Desbloquéalo antes de cargarlo.',
          'ENCRYPTED_PDF',
          422
        );
      }
      throw new DocumentUploadError(
        `No se pudo leer el archivo PDF ("${params.fileName}"): archivo dañado o formato no estándar.`,
        'CORRUPT_PDF',
        422
      );
    } finally {
      if (parser) {
        await parser.destroy().catch(() => {});
      }
    }
  }

  // Imágenes (PNG / JPEG / WEBP): se envían en memoria directamente a Gemini multimodal
  return {
    extractedText: '',
    pages: [],
    ocrMethod: 'gemini_multimodal',
    ocrConfidence: null,
    readableQuality: 'parcial',
    notes: 'Imagen preparada en memoria para lectura multimodal con Gemini.',
    sha256,
    byteSize,
    detectedMimeType,
    requiresMultimodalGemini: true,
  };
}

export function extractDeterministicLegalEntities(text: string) {
  const dates = Array.from(
    new Set(text.match(/\b\d{1,2}[\/-]\d{1,2}[\/-]\d{2,4}\b/g) || [])
  ).slice(0, 12);
  const amountsGs = Array.from(
    new Set(text.match(/(?:Gs\.?|PYG|guaran[íi]es)\s*[\d.,]+/gi) || [])
  ).slice(0, 12);
  const expedienteNumbers = Array.from(
    new Set(text.match(/(?:Exp\.?|Causa|N[°º])\s*\d{1,6}(?:\/\d{2,4})?/gi) || [])
  ).slice(0, 10);

  return {
    parties: [] as string[],
    dates,
    expedienteNumbers,
    amountsGs,
    obligations: [] as string[],
  };
}

export function getExtensionForMime(mimeType: string, fallbackName: string): string {
  if (mimeType === 'application/pdf') return '.pdf';
  if (mimeType === 'image/png') return '.png';
  if (mimeType === 'image/jpeg') return '.jpg';
  if (mimeType === 'image/webp') return '.webp';
  const ext = path.extname(fallbackName || '').toLowerCase();
  return ext || '.txt';
}
