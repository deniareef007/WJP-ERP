import type { RealtimeChannel } from '@supabase/supabase-js';
import { ERP_COLLECTIONS_TABLE, supabase } from './supabase';

/**
 * Daftar resmi koleksi WinataERP yang diizinkan disimpan di tabel `erp_collections`.
 * Allowlist ini mencegah penulisan nama koleksi sembarangan saat import JSON.
 */
export const ALL_SUPABASE_COLLECTIONS = [
  'customerPos',
  'masterEmployees',
  'masterItems',
  'masterPartners',
  'poDesignImages',
  'purchasingOrders',
  'users',
  'deliveryOrders',
  'inventoryMovements',
  'productionOrders',
  'productionLogs',
  'financeTransactions',
  'masterBoms',
  'masterMachines',
  'masterItemEditRequests',
] as const;

export type ErpCollectionName = (typeof ALL_SUPABASE_COLLECTIONS)[number];

const ALLOWED_COLLECTION_SET = new Set<string>(ALL_SUPABASE_COLLECTIONS);

const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const TIMESTAMP_FIELD_NAMES = new Set(['createdAt', 'updatedAt', 'reviewedAt']);
const SERVER_TIMESTAMP_SENTINEL = Symbol('serverTimestamp');

export interface ServerTimestampSentinel {
  readonly __sentinel: typeof SERVER_TIMESTAMP_SENTINEL;
}

/**
 * Pengganti ringan untuk Firestore Timestamp agar seluruh komponen UI
 * (.toDate() dan .toMillis()) tetap berjalan 100% kompatibel dengan JSONB Supabase.
 */
export class Timestamp {
  readonly seconds: number;
  readonly nanoseconds: number;

  constructor(seconds: number, nanoseconds = 0) {
    this.seconds = Math.floor(seconds);
    this.nanoseconds = Math.floor(nanoseconds);
  }

  toDate(): Date {
    return new Date(this.toMillis());
  }

  toMillis(): number {
    return this.seconds * 1000 + Math.floor(this.nanoseconds / 1_000_000);
  }

  toJSON(): string {
    return this.toDate().toISOString();
  }

  toString(): string {
    return this.toDate().toISOString();
  }

  valueOf(): number {
    return this.toMillis();
  }

  static now(): Timestamp {
    return Timestamp.fromMillis(Date.now());
  }

  static fromDate(date: Date): Timestamp {
    return Timestamp.fromMillis(date.getTime());
  }

  static fromMillis(ms: number): Timestamp {
    const safeMs = Number.isFinite(ms) ? ms : Date.now();
    const seconds = Math.floor(safeMs / 1000);
    const nanoseconds = Math.floor((safeMs - seconds * 1000) * 1_000_000);
    return new Timestamp(seconds, nanoseconds);
  }

  static fromAny(val: unknown): Timestamp | null {
    if (val === null || val === undefined) return null;
    if (val instanceof Timestamp) return val;
    if (val instanceof Date) {
      return Number.isNaN(val.getTime()) ? null : Timestamp.fromDate(val);
    }
    if (typeof val === 'number' && Number.isFinite(val)) {
      return Timestamp.fromMillis(val > 1e11 ? val : val * 1000);
    }
    if (typeof val === 'string') {
      const trimmed = val.trim();
      if (!trimmed) return null;
      const ms = Date.parse(trimmed);
      return Number.isNaN(ms) ? null : Timestamp.fromMillis(ms);
    }
    if (typeof val === 'object') {
      const obj = val as Record<string, unknown>;
      if (typeof obj.toMillis === 'function') {
        const ms = Number((obj as { toMillis: () => number }).toMillis());
        return Number.isFinite(ms) ? Timestamp.fromMillis(ms) : null;
      }
      const sec =
        typeof obj.seconds === 'number'
          ? obj.seconds
          : typeof obj._seconds === 'number'
          ? obj._seconds
          : null;
      if (sec !== null && Number.isFinite(sec)) {
        const nano =
          typeof obj.nanoseconds === 'number'
            ? obj.nanoseconds
            : typeof obj._nanoseconds === 'number'
            ? obj._nanoseconds
            : 0;
        return new Timestamp(sec, nano);
      }
    }
    return null;
  }
}

export function serverTimestamp(): ServerTimestampSentinel {
  return { __sentinel: SERVER_TIMESTAMP_SENTINEL };
}

function isPlainFirestoreTimestampObject(val: unknown): boolean {
  if (!val || typeof val !== 'object' || Array.isArray(val) || val instanceof Date || val instanceof Timestamp) {
    return false;
  }
  const obj = val as Record<string, unknown>;
  const keys = Object.keys(obj);
  if (keys.length === 0 || keys.length > 3) return false;
  const hasSec = typeof obj.seconds === 'number' || typeof obj._seconds === 'number';
  const validKeys = keys.every(
    (k) =>
      k === 'seconds' ||
      k === 'nanoseconds' ||
      k === '_seconds' ||
      k === '_nanoseconds' ||
      k === 'type'
  );
  return hasSec && validKeys;
}

function reviveValue(val: unknown, fieldName?: string): unknown {
  if (val === null || val === undefined) return val;
  if (val instanceof Timestamp) return val;
  if (val instanceof Date) return Timestamp.fromDate(val);

  if (fieldName && TIMESTAMP_FIELD_NAMES.has(fieldName)) {
    const ts = Timestamp.fromAny(val);
    if (ts) return ts;
  }

  if (isPlainFirestoreTimestampObject(val)) {
    const ts = Timestamp.fromAny(val);
    if (ts) return ts;
  }

  if (Array.isArray(val)) {
    return val.map((item) => reviveValue(item));
  }

  if (typeof val === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (DANGEROUS_KEYS.has(k)) continue;
      out[k] = reviveValue(v, k);
    }
    return out;
  }

  return val;
}

function serializeValue(val: unknown): unknown {
  if (val === undefined) return undefined;
  if (val === null) return null;
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (val instanceof Date) return Number.isNaN(val.getTime()) ? null : val.toISOString();

  if (typeof val === 'object') {
    const maybeSentinel = val as Partial<ServerTimestampSentinel>;
    if (maybeSentinel.__sentinel === SERVER_TIMESTAMP_SENTINEL) {
      return new Date().toISOString();
    }
    if (isPlainFirestoreTimestampObject(val)) {
      const ts = Timestamp.fromAny(val);
      return ts ? ts.toDate().toISOString() : null;
    }
    if (Array.isArray(val)) {
      return val.map((item) => {
        const serialized = serializeValue(item);
        return serialized === undefined ? null : serialized;
      });
    }
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (DANGEROUS_KEYS.has(k)) continue;
      const serialized = serializeValue(v);
      if (serialized !== undefined) {
        out[k] = serialized;
      }
    }
    return out;
  }

  if (typeof val === 'number' && !Number.isFinite(val)) {
    return 0;
  }

  return val;
}

function getDocId(colName: string, record: Record<string, unknown>, fallbackId?: string): string {
  if (colName === 'users') {
    if (typeof record.uid === 'string' && record.uid.trim()) return record.uid.trim();
    if (typeof record.id === 'string' && record.id.trim()) return record.id.trim();
  } else {
    if (typeof record.id === 'string' && record.id.trim()) return record.id.trim();
    if (typeof record.uid === 'string' && record.uid.trim()) return record.uid.trim();
  }
  return fallbackId || '';
}

function normalizeCollectionArray(colName: string, raw: unknown): Record<string, unknown>[] {
  if (!raw) return [];
  if (Array.isArray(raw)) {
    const result: Record<string, unknown>[] = [];
    for (let i = 0; i < raw.length; i++) {
      const item = raw[i];
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      const revived = reviveValue(item) as Record<string, unknown>;
      const id = getDocId(colName, revived, `${colName}_${i + 1}`);
      if (colName === 'users') {
        revived.uid = id;
      } else if (!revived.id) {
        revived.id = id;
      }
      result.push(revived);
    }
    return result;
  }
  if (typeof raw === 'object') {
    const result: Record<string, unknown>[] = [];
    for (const [key, item] of Object.entries(raw as Record<string, unknown>)) {
      if (DANGEROUS_KEYS.has(key)) continue;
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      const revived = reviveValue(item) as Record<string, unknown>;
      const id = getDocId(colName, revived, key);
      if (colName === 'users') {
        revived.uid = id;
      } else {
        revived.id = id;
      }
      result.push(revived);
    }
    return result;
  }
  return [];
}

function isAllowedCollection(name: string): name is ErpCollectionName {
  return ALLOWED_COLLECTION_SET.has(name);
}

function assertCollectionName(name: string): ErpCollectionName {
  if (!isAllowedCollection(name)) {
    throw new Error(`Nama koleksi tidak dikenali: "${name}"`);
  }
  return name;
}

export function isSupabaseMissingTableError(error: unknown): boolean {
  if (!error) return false;
  const obj = error as { code?: string; message?: string; details?: string };
  const code = String(obj.code || '');
  const msg = String(obj.message || (error instanceof Error ? error.message : error));
  return (
    code === 'PGRST205' ||
    code === '42P01' ||
    (msg.includes(ERP_COLLECTIONS_TABLE) &&
      (msg.includes('does not exist') ||
        msg.includes('Could not find the table') ||
        msg.includes('schema cache')))
  );
}

export function isSupabasePermissionError(error: unknown): boolean {
  if (!error) return false;
  const obj = error as { code?: string; message?: string };
  const code = String(obj.code || '');
  const msg = String(obj.message || (error instanceof Error ? error.message : error)).toLowerCase();
  return (
    code === '42501' ||
    msg.includes('row-level security') ||
    msg.includes('permission denied')
  );
}

export function isTransientNetworkError(error: unknown): boolean {
  if (!error) return false;
  const obj = error as { name?: string; message?: string; details?: string };
  const msg = `${obj.name || ''} ${obj.message || ''} ${obj.details || ''} ${
    error instanceof Error ? error.message : String(error)
  }`.toLowerCase();
  return (
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('network request failed') ||
    msg.includes('load failed') ||
    msg.includes('err_network') ||
    msg.includes('timeout') ||
    msg.includes('econnreset') ||
    msg.includes('abort')
  );
}

const LOCAL_CACHE_PREFIX = 'winata_erp_col_cache_v1_';

function readLocalCollectionFallback(colName: ErpCollectionName): Record<string, unknown>[] | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(`${LOCAL_CACHE_PREFIX}${colName}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    return normalizeCollectionArray(colName, parsed);
  } catch {
    return null;
  }
}

function writeLocalCollectionFallback(
  colName: ErpCollectionName,
  serializedOrDocs: Record<string, unknown>[]
): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const json = JSON.stringify(serializedOrDocs);
    if (json.length > 900_000) return;
    window.localStorage.setItem(`${LOCAL_CACHE_PREFIX}${colName}`, json);
  } catch {
    // Abaikan jika quota localStorage penuh
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function withNetworkRetry<T>(task: () => Promise<T>, maxAttempts = 3): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await task();
    } catch (err) {
      lastErr = err;
      if (!isTransientNetworkError(err) || attempt === maxAttempts) {
        throw err;
      }
      await sleep(attempt === 1 ? 350 : 900);
    }
  }
  throw lastErr;
}

// ============================================================================
// In-Memory Cache, Write Queue, Batched Initial Load & Realtime Sync
// ============================================================================

const collectionCache = new Map<ErpCollectionName, Record<string, unknown>[]>();
const collectionWriteQueues = new Map<ErpCollectionName, Promise<unknown>>();
const listenersByCollection = new Map<
  ErpCollectionName,
  Set<() => void>
>();
const tableMissingListeners = new Set<(missing: boolean) => void>();

let tableMissingFlag = false;
let realtimeChannel: RealtimeChannel | null = null;
let visibilityBound = false;
let bulkLoadPromise: Promise<void> | null = null;
let lastBulkLoadAt = 0;

function setTableMissingFlag(missing: boolean) {
  if (tableMissingFlag !== missing) {
    tableMissingFlag = missing;
    tableMissingListeners.forEach((cb) => cb(missing));
  }
}

export function subscribeTableMissing(cb: (missing: boolean) => void): () => void {
  tableMissingListeners.add(cb);
  cb(tableMissingFlag);
  return () => {
    tableMissingListeners.delete(cb);
  };
}

function notifyCollectionListeners(colName: ErpCollectionName) {
  const subs = listenersByCollection.get(colName);
  if (!subs || subs.size === 0) return;
  subs.forEach((cb) => {
    try {
      cb();
    } catch (err) {
      console.error(`Snapshot listener error (${colName}):`, err);
    }
  });
}

function enqueueCollectionWrite<T>(
  colName: ErpCollectionName,
  task: () => Promise<T>
): Promise<T> {
  const prev = collectionWriteQueues.get(colName) ?? Promise.resolve();
  const next = prev.then(task, task);
  collectionWriteQueues.set(
    colName,
    next.catch(() => undefined)
  );
  return next;
}

let retryTimer: ReturnType<typeof setTimeout> | null = null;
let onlineBound = false;

function scheduleBackgroundReconnect() {
  if (typeof window === 'undefined') return;
  if (!onlineBound) {
    onlineBound = true;
    window.addEventListener('online', () => {
      if (getActiveListenerCount() > 0) {
        void refreshAllCollections().catch(() => undefined);
      }
    });
  }
  if (retryTimer) return;
  retryTimer = setTimeout(() => {
    retryTimer = null;
    if (getActiveListenerCount() > 0) {
      void refreshAllCollections().catch(() => undefined);
    }
  }, 5000);
}

async function fetchCollectionFromRemote(
  colName: ErpCollectionName
): Promise<Record<string, unknown>[]> {
  return withNetworkRetry(async () => {
    const { data, error } = await supabase
      .from(ERP_COLLECTIONS_TABLE)
      .select('data')
      .eq('collection_name', colName)
      .maybeSingle();

    if (error) {
      if (isSupabaseMissingTableError(error)) {
        setTableMissingFlag(true);
        collectionCache.set(colName, []);
        return [];
      }
      throw new Error(error.message || `Gagal membaca koleksi ${colName} dari Supabase.`);
    }

    setTableMissingFlag(false);
    const docs = normalizeCollectionArray(colName, data?.data);
    collectionCache.set(colName, docs);
    writeLocalCollectionFallback(
      colName,
      docs.map((d) => serializeValue(d) as Record<string, unknown>)
    );
    return docs;
  }, 3);
}

async function fetchAllCollectionsBatched(force = false): Promise<void> {
  const now = Date.now();
  if (!force && bulkLoadPromise) {
    return bulkLoadPromise;
  }
  if (!force && now - lastBulkLoadAt < 2500 && collectionCache.size === ALL_SUPABASE_COLLECTIONS.length) {
    return;
  }

  bulkLoadPromise = (async () => {
    try {
      const { data, error } = await withNetworkRetry(async () => {
        const res = await supabase
          .from(ERP_COLLECTIONS_TABLE)
          .select('collection_name, data');
        if (res.error && isTransientNetworkError(res.error)) {
          throw new Error(res.error.message || 'TypeError: Failed to fetch');
        }
        return res;
      }, 2);

      if (error) {
        if (isSupabaseMissingTableError(error)) {
          setTableMissingFlag(true);
          for (const col of ALL_SUPABASE_COLLECTIONS) {
            if (!collectionCache.has(col)) collectionCache.set(col, []);
          }
          return;
        }
        throw new Error(error.message || 'Gagal memuat data dari Supabase.');
      }

      setTableMissingFlag(false);
      const seen = new Set<ErpCollectionName>();
      for (const row of data ?? []) {
        const name = String(row.collection_name || '');
        if (!isAllowedCollection(name)) continue;
        seen.add(name);
        const docs = normalizeCollectionArray(name, row.data);
        collectionCache.set(name, docs);
        writeLocalCollectionFallback(
          name,
          docs.map((d) => serializeValue(d) as Record<string, unknown>)
        );
      }
      for (const col of ALL_SUPABASE_COLLECTIONS) {
        if (!seen.has(col)) {
          collectionCache.set(col, []);
        }
      }
      lastBulkLoadAt = Date.now();
    } catch (batchErr) {
      if (!isTransientNetworkError(batchErr)) {
        throw batchErr;
      }
      // Fallback: jika 1 query gabungan terlalu besar / terputus, tarik per koleksi secara bertahap
      let anySuccess = false;
      let lastColErr: unknown = batchErr;
      const chunkSize = 4;
      for (let i = 0; i < ALL_SUPABASE_COLLECTIONS.length; i += chunkSize) {
        const chunk = ALL_SUPABASE_COLLECTIONS.slice(i, i + chunkSize);
        const results = await Promise.allSettled(
          chunk.map((col) => fetchCollectionFromRemote(col))
        );
        results.forEach((r, idx) => {
          const colName = chunk[idx];
          if (r.status === 'fulfilled') {
            anySuccess = true;
          } else {
            lastColErr = r.reason;
            if (!collectionCache.has(colName)) {
              const local = readLocalCollectionFallback(colName);
              if (local) {
                collectionCache.set(colName, local);
              }
            }
          }
        });
      }

      if (anySuccess) {
        lastBulkLoadAt = Date.now();
        return;
      }

      // Jika benar-benar offline / jaringan terputus sementara, pulihkan dari cache lokal bila ada & jadwalkan reconnect
      let restoredAnyCache = false;
      for (const col of ALL_SUPABASE_COLLECTIONS) {
        if (collectionCache.has(col)) {
          restoredAnyCache = true;
        } else {
          const local = readLocalCollectionFallback(col);
          if (local) {
            collectionCache.set(col, local);
            restoredAnyCache = true;
          }
        }
      }
      scheduleBackgroundReconnect();
      if (restoredAnyCache) {
        return;
      }
      throw lastColErr instanceof Error ? lastColErr : new Error(String(lastColErr));
    }
  })().finally(() => {
    bulkLoadPromise = null;
  });

  return bulkLoadPromise;
}

async function persistCollectionToRemote(
  colName: ErpCollectionName,
  docs: Record<string, unknown>[]
): Promise<void> {
  const serializedDocs = docs.map((d) => serializeValue(d) as Record<string, unknown>);
  const { error } = await withNetworkRetry(async () => {
    const res = await supabase
      .from(ERP_COLLECTIONS_TABLE)
      .upsert(
        {
          collection_name: colName,
          data: serializedDocs,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'collection_name' }
      );
    if (res.error && isTransientNetworkError(res.error)) {
      throw new Error(res.error.message || 'TypeError: Failed to fetch');
    }
    return res;
  }, 3);

  if (error) {
    if (isSupabaseMissingTableError(error)) {
      setTableMissingFlag(true);
      throw new Error(
        'Tabel public.erp_collections belum dibuat di Supabase. Jalankan perintah SQL CREATE TABLE 1x di SQL Editor Supabase.'
      );
    }
    if (isSupabasePermissionError(error)) {
      throw new Error(
        'Akses ditolak oleh RLS Supabase. Pastikan Anda sudah login dan policy erp_collections sudah dijalankan.'
      );
    }
    throw new Error(error.message || `Gagal menyimpan koleksi ${colName} ke Supabase.`);
  }

  setTableMissingFlag(false);
  const revived = normalizeCollectionArray(colName, serializedDocs);
  collectionCache.set(colName, revived);
  writeLocalCollectionFallback(colName, serializedDocs);
  notifyCollectionListeners(colName);
}

function ensureRealtimeConnected() {
  if (!realtimeChannel) {
    realtimeChannel = supabase
      .channel('winata_erp_collections_realtime')
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: ERP_COLLECTIONS_TABLE,
        },
        (payload) => {
          const record =
            payload.eventType === 'DELETE'
              ? (payload.old as { collection_name?: string; data?: unknown } | null)
              : (payload.new as { collection_name?: string; data?: unknown } | null);
          const colName = String(record?.collection_name || '');
          if (!isAllowedCollection(colName)) return;

          if (payload.eventType === 'DELETE') {
            collectionCache.set(colName, []);
            notifyCollectionListeners(colName);
            return;
          }

          if (record && 'data' in record) {
            const revived = normalizeCollectionArray(colName, record.data);
            collectionCache.set(colName, revived);
            notifyCollectionListeners(colName);
          } else {
            // Jika payload JSONB besar dipotong Realtime, tarik ulang koleksi tsb
            void fetchCollectionFromRemote(colName)
              .then(() => notifyCollectionListeners(colName))
              .catch(() => undefined);
          }
        }
      )
      .subscribe();
  }

  if (!visibilityBound && typeof document !== 'undefined') {
    visibilityBound = true;
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && getActiveListenerCount() > 0) {
        void refreshAllCollections().catch(() => undefined);
      }
    });
  }
}

function getActiveListenerCount(): number {
  let count = 0;
  listenersByCollection.forEach((set) => {
    count += set.size;
  });
  return count;
}

function maybeCleanupRealtime() {
  if (getActiveListenerCount() === 0 && realtimeChannel) {
    void supabase.removeChannel(realtimeChannel);
    realtimeChannel = null;
  }
}

export async function refreshAllCollections(): Promise<void> {
  await fetchAllCollectionsBatched(true);
  for (const col of ALL_SUPABASE_COLLECTIONS) {
    notifyCollectionListeners(col);
  }
}

export function clearCollectionCache(): void {
  collectionCache.clear();
  lastBulkLoadAt = 0;
  if (realtimeChannel) {
    void supabase.removeChannel(realtimeChannel);
    realtimeChannel = null;
  }
}

// ============================================================================
// Firestore-Compatible Primitives Backed by Supabase `erp_collections`
// ============================================================================

export const db = { __supabaseStore: true } as const;
type DbHandle = typeof db;

export interface CollectionRef {
  readonly __kind: 'collection';
  readonly name: ErpCollectionName;
}

export interface DocRef {
  readonly __kind: 'doc';
  readonly collectionName: ErpCollectionName;
  readonly id: string;
}

export type WhereOp = '==' | '!=' | 'in' | 'array-contains';

export interface WhereConstraint {
  readonly __kind: 'where';
  readonly field: string;
  readonly op: WhereOp;
  readonly value: unknown;
}

export interface QueryRef {
  readonly __kind: 'query';
  readonly collectionName: ErpCollectionName;
  readonly constraints: WhereConstraint[];
}

export interface DocSnapshot {
  readonly id: string;
  readonly ref: DocRef;
  exists: () => boolean;
  data: () => Record<string, unknown> | undefined;
}

export interface QueryDocSnapshot {
  readonly id: string;
  readonly ref: DocRef;
  exists: () => true;
  data: () => Record<string, unknown>;
}

export interface QuerySnapshot {
  readonly docs: QueryDocSnapshot[];
  readonly empty: boolean;
  readonly size: number;
  forEach: (cb: (doc: QueryDocSnapshot) => void) => void;
}

export function collection(_db: DbHandle, name: string): CollectionRef {
  return {
    __kind: 'collection',
    name: assertCollectionName(name),
  };
}

export function doc(_db: DbHandle, collectionName: string, id: string): DocRef {
  const cleanId = String(id || '').trim();
  if (!cleanId) {
    throw new Error(`ID dokumen tidak boleh kosong untuk koleksi ${collectionName}`);
  }
  return {
    __kind: 'doc',
    collectionName: assertCollectionName(collectionName),
    id: cleanId,
  };
}

export function where(field: string, op: WhereOp, value: unknown): WhereConstraint {
  return { __kind: 'where', field, op, value };
}

export function query(
  target: CollectionRef | QueryRef,
  ...constraints: WhereConstraint[]
): QueryRef {
  if (target.__kind === 'query') {
    return {
      __kind: 'query',
      collectionName: target.collectionName,
      constraints: [...target.constraints, ...constraints],
    };
  }
  return {
    __kind: 'query',
    collectionName: target.name,
    constraints,
  };
}

function getNestedField(obj: Record<string, unknown>, path: string): unknown {
  if (!path.includes('.')) return obj[path];
  const parts = path.split('.');
  let cur: unknown = obj;
  for (const part of parts) {
    if (!cur || typeof cur !== 'object') return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}

function applyDotUpdates(
  target: Record<string, unknown>,
  patch: Record<string, unknown>
): Record<string, unknown> {
  const clone: Record<string, unknown> = { ...target };
  for (const [key, rawVal] of Object.entries(patch)) {
    if (DANGEROUS_KEYS.has(key)) continue;
    const val = rawVal;
    if (val === undefined) continue;
    if (!key.includes('.')) {
      clone[key] = val;
    } else {
      const parts = key.split('.').filter((p) => p && !DANGEROUS_KEYS.has(p));
      if (parts.length === 0) continue;
      let cursor: Record<string, unknown> = clone;
      for (let i = 0; i < parts.length - 1; i++) {
        const part = parts[i];
        const next = cursor[part];
        cursor[part] =
          next && typeof next === 'object' && !Array.isArray(next)
            ? { ...(next as Record<string, unknown>) }
            : {};
        cursor = cursor[part] as Record<string, unknown>;
      }
      cursor[parts[parts.length - 1]] = val;
    }
  }
  return clone;
}

function matchesConstraints(
  record: Record<string, unknown>,
  constraints: WhereConstraint[]
): boolean {
  for (const c of constraints) {
    const fieldVal = getNestedField(record, c.field);
    switch (c.op) {
      case '==':
        if (fieldVal !== c.value) return false;
        break;
      case '!=':
        if (fieldVal === c.value) return false;
        break;
      case 'in':
        if (!Array.isArray(c.value) || !c.value.includes(fieldVal)) return false;
        break;
      case 'array-contains':
        if (!Array.isArray(fieldVal) || !fieldVal.includes(c.value)) return false;
        break;
    }
  }
  return true;
}

function buildQuerySnapshot(
  colName: ErpCollectionName,
  constraints: WhereConstraint[]
): QuerySnapshot {
  const rawDocs = collectionCache.get(colName) ?? [];
  const filtered =
    constraints.length === 0
      ? rawDocs
      : rawDocs.filter((r) => matchesConstraints(r, constraints));

  const docs: QueryDocSnapshot[] = filtered.map((record) => {
    const id = getDocId(colName, record);
    const docRef: DocRef = { __kind: 'doc', collectionName: colName, id };
    return {
      id,
      ref: docRef,
      exists: () => true as const,
      data: () => ({ ...record }),
    };
  });

  return {
    docs,
    empty: docs.length === 0,
    size: docs.length,
    forEach: (cb) => docs.forEach(cb),
  };
}

export async function getDoc(ref: DocRef): Promise<DocSnapshot> {
  const docs = collectionCache.has(ref.collectionName)
    ? collectionCache.get(ref.collectionName)!
    : await fetchCollectionFromRemote(ref.collectionName);

  const found = docs.find((d) => getDocId(ref.collectionName, d) === ref.id);
  return {
    id: ref.id,
    ref,
    exists: () => Boolean(found),
    data: () => (found ? { ...found } : undefined),
  };
}

export async function getDocs(target: CollectionRef | QueryRef): Promise<QuerySnapshot> {
  const colName = target.__kind === 'collection' ? target.name : target.collectionName;
  const constraints = target.__kind === 'query' ? target.constraints : [];
  await fetchCollectionFromRemote(colName);
  return buildQuerySnapshot(colName, constraints);
}

export async function setDoc(
  ref: DocRef,
  data: Record<string, unknown>,
  options?: { merge?: boolean }
): Promise<void> {
  await enqueueCollectionWrite(ref.collectionName, async () => {
    const current = collectionCache.has(ref.collectionName)
      ? [...collectionCache.get(ref.collectionName)!]
      : [...(await fetchCollectionFromRemote(ref.collectionName))];

    const idx = current.findIndex((d) => getDocId(ref.collectionName, d) === ref.id);
    const idFields =
      ref.collectionName === 'users' ? { uid: ref.id } : { id: ref.id };

    const nextDoc =
      options?.merge && idx >= 0
        ? applyDotUpdates(current[idx], { ...data, ...idFields })
        : { ...data, ...idFields };

    if (idx >= 0) {
      current[idx] = nextDoc;
    } else {
      current.push(nextDoc);
    }

    await persistCollectionToRemote(ref.collectionName, current);
  });
}

export async function updateDoc(
  ref: DocRef,
  data: Record<string, unknown>
): Promise<void> {
  await enqueueCollectionWrite(ref.collectionName, async () => {
    const current = collectionCache.has(ref.collectionName)
      ? [...collectionCache.get(ref.collectionName)!]
      : [...(await fetchCollectionFromRemote(ref.collectionName))];

    const idx = current.findIndex((d) => getDocId(ref.collectionName, d) === ref.id);
    if (idx < 0) {
      throw new Error(`Dokumen tidak ditemukan: ${ref.collectionName}/${ref.id}`);
    }

    const idFields =
      ref.collectionName === 'users' ? { uid: ref.id } : { id: ref.id };
    current[idx] = applyDotUpdates(current[idx], { ...data, ...idFields });
    await persistCollectionToRemote(ref.collectionName, current);
  });
}

export async function deleteDoc(ref: DocRef): Promise<void> {
  await enqueueCollectionWrite(ref.collectionName, async () => {
    const current = collectionCache.has(ref.collectionName)
      ? [...collectionCache.get(ref.collectionName)!]
      : [...(await fetchCollectionFromRemote(ref.collectionName))];

    const next = current.filter((d) => getDocId(ref.collectionName, d) !== ref.id);
    await persistCollectionToRemote(ref.collectionName, next);
  });
}

type BatchOp =
  | { type: 'set'; ref: DocRef; data: Record<string, unknown>; merge: boolean }
  | { type: 'update'; ref: DocRef; data: Record<string, unknown> }
  | { type: 'delete'; ref: DocRef };

export interface WriteBatch {
  set: (ref: DocRef, data: Record<string, unknown>, options?: { merge?: boolean }) => WriteBatch;
  update: (ref: DocRef, data: Record<string, unknown>) => WriteBatch;
  delete: (ref: DocRef) => WriteBatch;
  commit: () => Promise<void>;
}

export function writeBatch(_db: DbHandle): WriteBatch {
  const ops: BatchOp[] = [];
  const batch: WriteBatch = {
    set(ref, data, options) {
      ops.push({ type: 'set', ref, data, merge: Boolean(options?.merge) });
      return batch;
    },
    update(ref, data) {
      ops.push({ type: 'update', ref, data });
      return batch;
    },
    delete(ref) {
      ops.push({ type: 'delete', ref });
      return batch;
    },
    async commit() {
      if (ops.length === 0) return;

      const grouped = new Map<ErpCollectionName, BatchOp[]>();
      for (const op of ops) {
        const list = grouped.get(op.ref.collectionName) ?? [];
        list.push(op);
        grouped.set(op.ref.collectionName, list);
      }

      for (const [colName, colOps] of grouped.entries()) {
        await enqueueCollectionWrite(colName, async () => {
          const current = collectionCache.has(colName)
            ? [...collectionCache.get(colName)!]
            : [...(await fetchCollectionFromRemote(colName))];

          const byId = new Map<string, Record<string, unknown>>();
          for (const rec of current) {
            const id = getDocId(colName, rec);
            if (id) byId.set(id, rec);
          }

          for (const op of colOps) {
            const idFields = colName === 'users' ? { uid: op.ref.id } : { id: op.ref.id };
            if (op.type === 'set') {
              const existing = byId.get(op.ref.id);
              const nextDoc =
                op.merge && existing
                  ? applyDotUpdates(existing, { ...op.data, ...idFields })
                  : { ...op.data, ...idFields };
              byId.set(op.ref.id, nextDoc);
            } else if (op.type === 'update') {
              const existing = byId.get(op.ref.id);
              if (existing) {
                byId.set(op.ref.id, applyDotUpdates(existing, { ...op.data, ...idFields }));
              }
            } else if (op.type === 'delete') {
              byId.delete(op.ref.id);
            }
          }

          await persistCollectionToRemote(colName, Array.from(byId.values()));
        });
      }
    },
  };
  return batch;
}

export function onSnapshot(
  target: CollectionRef | QueryRef,
  onNext: (snapshot: QuerySnapshot) => void,
  onError?: (error: Error) => void
): () => void {
  const colName = target.__kind === 'collection' ? target.name : target.collectionName;
  const constraints = target.__kind === 'query' ? target.constraints : [];

  let active = true;
  const emit = () => {
    if (!active) return;
    onNext(buildQuerySnapshot(colName, constraints));
  };

  const subs = listenersByCollection.get(colName) ?? new Set<() => void>();
  subs.add(emit);
  listenersByCollection.set(colName, subs);

  ensureRealtimeConnected();

  if (collectionCache.has(colName)) {
    emit();
  }

  // Muat seluruh koleksi dalam 1 query batch (dengan retry & fallback per-koleksi)
  void fetchAllCollectionsBatched(false)
    .then(() => {
      emit();
    })
    .catch((err) => {
      if (!active) return;
      if (collectionCache.has(colName)) {
        emit();
        return;
      }
      const wrapped = err instanceof Error ? err : new Error(String(err));
      if (onError) {
        onError(wrapped);
      } else {
        console.warn(`onSnapshot warning (${colName}):`, wrapped.message);
      }
    });

  return () => {
    active = false;
    const set = listenersByCollection.get(colName);
    if (set) {
      set.delete(emit);
      if (set.size === 0) listenersByCollection.delete(colName);
    }
    maybeCleanupRealtime();
  };
}

