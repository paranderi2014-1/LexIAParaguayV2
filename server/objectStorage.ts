import crypto from 'crypto';
import { DEFAULT_MAX_UPLOAD_BYTES } from './envConfig';

export type StorageBackendKind = 'memory';

export interface StorageBackendStatus {
  backend: StorageBackendKind;
  persistent: boolean;
  ephemeralWarning: boolean;
  bucketConfigured: boolean;
  endpointHost: string | null;
  detail: string;
}

export class ObjectStorageError extends Error {
  readonly code: string;
  readonly statusCode: number;

  constructor(message: string, code: string, statusCode = 500) {
    super(message);
    this.name = 'ObjectStorageError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

// Almacenamiento en memoria acotado e aislado por tenant (cero dependencias de disco ni S3)
const MAX_TOTAL_MEMORY_BYTES = 120 * 1024 * 1024; // 120 MB tope global
const memoryObjects = new Map<string, { buffer: Buffer; createdAt: number; contentType: string }>();
let totalStoredBytes = 0;

const runtimeSigningSecret = crypto.randomBytes(32).toString('hex');

function getSigningSecret(): string {
  return process.env.SESSION_SECRET?.trim() || runtimeSigningSecret;
}

function sanitizeSegment(input: string): string {
  return input.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120) || 'default';
}

export function buildTenantObjectKey(tenantId: string, extension: string): string {
  const safeTenant = sanitizeSegment(tenantId);
  const safeExt = extension.replace(/[^a-z0-9.]/gi, '').slice(0, 10) || '.bin';
  const normalizedExt = safeExt.startsWith('.') ? safeExt : `.${safeExt}`;
  return `${safeTenant}/${crypto.randomUUID()}${normalizedExt}`;
}

export function verifyTenantOwnsKey(tenantId: string, storageKey: string): boolean {
  const safeTenant = sanitizeSegment(tenantId);
  const normalized = storageKey.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!normalized || normalized.includes('..') || normalized.includes('\0')) {
    return false;
  }
  return normalized.startsWith(`${safeTenant}/`);
}

export function getStorageBackendStatus(): StorageBackendStatus {
  return {
    backend: 'memory',
    persistent: false,
    ephemeralWarning: false,
    bucketConfigured: false,
    endpointHost: null,
    detail:
      'Procesamiento en memoria aislado por organización (sin carpetas en disco ni configuración externa).',
  };
}

export function createSignedDownloadToken(params: {
  tenantId: string;
  docId: string;
  storageKey: string;
  ttlSeconds?: number;
}): { token: string; expiresAt: number } {
  const ttl = Math.min(3600, Math.max(30, params.ttlSeconds ?? 300));
  const expiresAt = Math.floor(Date.now() / 1000) + ttl;
  const payload = `${params.tenantId}.${params.docId}.${params.storageKey}.${expiresAt}`;
  const sig = crypto.createHmac('sha256', getSigningSecret()).update(payload).digest('hex');
  return { token: `${expiresAt}.${sig}`, expiresAt };
}

export function verifySignedDownloadToken(params: {
  token: string;
  tenantId: string;
  docId: string;
  storageKey: string;
}): boolean {
  const parts = String(params.token || '').split('.');
  if (parts.length !== 2) return false;
  const expiresAt = Number(parts[0]);
  const providedSig = parts[1];
  if (!Number.isFinite(expiresAt) || expiresAt < Math.floor(Date.now() / 1000)) {
    return false;
  }
  const payload = `${params.tenantId}.${params.docId}.${params.storageKey}.${expiresAt}`;
  const expectedSig = crypto.createHmac('sha256', getSigningSecret()).update(payload).digest('hex');
  const a = Buffer.from(providedSig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function evictIfNeeded(incomingBytes: number) {
  if (totalStoredBytes + incomingBytes <= MAX_TOTAL_MEMORY_BYTES) return;
  for (const [key, entry] of memoryObjects.entries()) {
    memoryObjects.delete(key);
    totalStoredBytes -= entry.buffer.byteLength;
    if (totalStoredBytes + incomingBytes <= MAX_TOTAL_MEMORY_BYTES) break;
  }
}

export async function putTenantObject(params: {
  tenantId: string;
  buffer: Buffer;
  extension: string;
  contentType?: string;
}): Promise<{ storageKey: string; sha256: string; backend: StorageBackendKind }> {
  if (params.buffer.byteLength === 0) {
    throw new ObjectStorageError('El archivo está vacío.', 'EMPTY_FILE', 400);
  }
  if (params.buffer.byteLength > DEFAULT_MAX_UPLOAD_BYTES) {
    throw new ObjectStorageError(
      `El archivo excede el límite máximo permitido de ${Math.round(DEFAULT_MAX_UPLOAD_BYTES / (1024 * 1024))} MB.`,
      'FILE_TOO_LARGE',
      413
    );
  }

  const storageKey = buildTenantObjectKey(params.tenantId, params.extension);
  const sha256 = crypto.createHash('sha256').update(params.buffer).digest('hex');

  evictIfNeeded(params.buffer.byteLength);
  const copy = Buffer.from(params.buffer);
  memoryObjects.set(storageKey, {
    buffer: copy,
    createdAt: Date.now(),
    contentType: params.contentType || 'application/octet-stream',
  });
  totalStoredBytes += copy.byteLength;

  return { storageKey, sha256, backend: 'memory' };
}

export async function getTenantObject(
  tenantId: string,
  storageKey: string
): Promise<Buffer | null> {
  if (!verifyTenantOwnsKey(tenantId, storageKey)) {
    throw new ObjectStorageError('Acceso denegado fuera del tenant.', 'PATH_TRAVERSAL_BLOCKED', 403);
  }
  const entry = memoryObjects.get(storageKey);
  return entry ? entry.buffer : null;
}

export async function deleteTenantObject(
  tenantId: string,
  storageKey?: string | null
): Promise<void> {
  if (!storageKey || !verifyTenantOwnsKey(tenantId, storageKey)) return;
  const entry = memoryObjects.get(storageKey);
  if (entry) {
    memoryObjects.delete(storageKey);
    totalStoredBytes = Math.max(0, totalStoredBytes - entry.buffer.byteLength);
  }
}
