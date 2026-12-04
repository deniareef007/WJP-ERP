export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
  };
}

let currentAuthMeta: { userId?: string | null; email?: string | null } = {};

export function setErrorContextUser(meta: { userId?: string | null; email?: string | null } | null) {
  currentAuthMeta = meta ? { userId: meta.userId ?? null, email: meta.email ?? null } : {};
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: currentAuthMeta.userId ?? null,
      email: currentAuthMeta.email ?? null,
    },
    operationType,
    path,
  };
  console.error('Supabase Store Error:', errInfo.operationType, errInfo.path, errInfo.error);
  throw new Error(errInfo.error);
}

export function generateDocId(prefix: string, suffix?: string | number): string {
  const cleanPrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 20) || 'doc';
  const uniquePart =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 12)
      : `${Math.random().toString(36).slice(2, 8)}${Math.random().toString(36).slice(2, 6)}`;
  const extra = suffix !== undefined ? `_${String(suffix).replace(/[^a-zA-Z0-9_-]/g, '')}` : '';
  return `${cleanPrefix}_${Date.now()}_${uniquePart}${extra}`.slice(0, 128);
}

export function sanitizeUpperCode(value: string, maxLen = 50): string {
  return value
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '-')
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, maxLen);
}

const utf8Encoder = new TextEncoder();

export function clampText(value: string, maxBytes: number): string {
  const trimmed = value.trim();
  if (utf8Encoder.encode(trimmed).length <= maxBytes) {
    return trimmed;
  }
  let result = '';
  let byteCount = 0;
  for (const ch of trimmed) {
    const chBytes = utf8Encoder.encode(ch).length;
    if (byteCount + chBytes > maxBytes) break;
    result += ch;
    byteCount += chBytes;
  }
  return result.trim();
}

export function clampNonNegativeNumber(value: number): number {
  if (!Number.isFinite(value) || Number.isNaN(value)) return 0;
  return Math.max(0, value);
}

export function extractFriendlyFirestoreError(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.error === 'string') {
      return parsed.error;
    }
  } catch {
    // Plain error string
  }
  return raw;
}
