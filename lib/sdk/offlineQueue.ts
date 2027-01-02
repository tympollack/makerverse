// lib/sdk/offlineQueue.ts
/**
 * Makerverse Headless Offline Demand Queue & Flush Worker
 *
 * Queues shopper demand actions (interest signals, drop notify signups, NFC taps)
 * on flaky mobile connections with pluggable storage adapters compatible with
 * SQLite, Hive/key-value boxes, IndexedDB, or in-memory buffers.
 *
 * Security invariants:
 *  - Never logs email addresses, auth tokens, or personal data.
 *  - SQLite adapter uses parameterized statements exclusively.
 */

export type DemandActionType =
  | "signal_interest"
  | "unsignal_interest"
  | "notify_drop"
  | "nfc_demand_tap";

export type DemandQueueItemStatus = "pending" | "in_flight" | "failed_permanent";

export type OverflowPolicy = "drop_oldest" | "reject";

export interface QueuedDemandItem {
  id: string;
  type: DemandActionType;
  productId: string;
  batchId?: string;
  active?: boolean;
  signalStrength?: number;
  email?: string;
  metadata?: Record<string, unknown>;
  createdAt: number;
  updatedAt: number;
  attempts: number;
  nextRetryAt: number;
  lastError?: string;
  status: DemandQueueItemStatus;
}

export interface EnqueueDemandInput {
  id?: string;
  type: DemandActionType;
  productId: string;
  batchId?: string;
  active?: boolean;
  signalStrength?: number;
  email?: string;
  metadata?: Record<string, unknown>;
}

export interface DemandQueueStats {
  pending: number;
  inFlight: number;
  failedPermanent: number;
  total: number;
}

export interface DemandQueueFlushResult {
  synced: number;
  retried: number;
  failedPermanent: number;
  skipped: number;
  remaining: number;
  pausedReason?: "auth_required" | "offline" | "already_flushing";
}

export interface DemandSendResult {
  ok: boolean;
  status?: number;
  retryable?: boolean;
  authRequired?: boolean;
  error?: string;
}

export type DemandItemSender = (item: QueuedDemandItem) => Promise<DemandSendResult>;

/**
 * Storage contract implemented by SQLite, Hive, IndexedDB, or memory backends.
 */
export interface DemandQueueStorageAdapter {
  loadAll(): Promise<QueuedDemandItem[]>;
  upsert(item: QueuedDemandItem): Promise<void>;
  remove(id: string): Promise<void>;
  clear(): Promise<void>;
  count?(): Promise<number>;
}

/**
 * Minimal parameterized SQLite driver interface
 * (compatible with better-sqlite3 wrappers, expo-sqlite, Capacitor SQLite, sqflite).
 */
export interface SqliteDriverLike {
  execute(sql: string, params?: unknown[]): Promise<void>;
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
}

/**
 * Minimal Hive / key-value box interface (AsyncStorage, Hive Box, etc.).
 */
export interface KeyValueBoxLike {
  get(key: string): Promise<string | null> | string | null;
  put(key: string, value: string): Promise<void> | void;
  delete(key: string): Promise<void> | void;
  values(): Promise<Iterable<string>> | Iterable<string>;
  clear(): Promise<void> | void;
}

export interface OfflineDemandQueueOptions {
  storage?: DemandQueueStorageAdapter;
  sender?: DemandItemSender;
  maxQueueSize?: number;
  overflowPolicy?: OverflowPolicy;
  maxAttempts?: number;
  baseBackoffMs?: number;
  maxBackoffMs?: number;
  /** Optional random provider [0, 1) for jitter (injectable for deterministic tests). */
  jitterRandom?: () => number;
  /** Optional clock (Unix ms) for deterministic tests. */
  clock?: () => number;
  isOnline?: () => boolean;
  onPermanentFailure?: (item: QueuedDemandItem) => void;
  onSynced?: (item: QueuedDemandItem) => void;
  onAuthRequired?: (item: QueuedDemandItem) => void;
}

export type DemandQueueListener = (stats: DemandQueueStats) => void;

const DEFAULT_MAX_QUEUE_SIZE = 200;
const DEFAULT_MAX_ATTEMPTS = 5;
const DEFAULT_BASE_BACKOFF_MS = 1_000;
const DEFAULT_MAX_BACKOFF_MS = 60_000;
const DEFAULT_SQLITE_TABLE = "makerverse_demand_queue";

function generateItemId(): string {
  if (typeof globalThis.crypto?.randomUUID === "function") {
    return globalThis.crypto.randomUUID();
  }
  return `dq_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Computes capped exponential backoff with optional jitter.
 */
export function computeBackoffMs(
  attempts: number,
  baseBackoffMs = DEFAULT_BASE_BACKOFF_MS,
  maxBackoffMs = DEFAULT_MAX_BACKOFF_MS,
  jitterRandom?: () => number,
): number {
  const safeAttempts = Math.max(1, attempts);
  const raw = Math.min(maxBackoffMs, baseBackoffMs * Math.pow(2, safeAttempts - 1));
  if (!jitterRandom) return raw;
  const factor = 0.8 + jitterRandom() * 0.4; // +/- 20% jitter
  return Math.min(maxBackoffMs, Math.round(raw * factor));
}

export function classifyHttpFailure(status: number): {
  retryable: boolean;
  authRequired: boolean;
} {
  if (status === 401 || status === 403) {
    return { retryable: true, authRequired: true };
  }
  if (status === 408 || status === 425 || status === 429 || status >= 500) {
    return { retryable: true, authRequired: false };
  }
  return { retryable: false, authRequired: false };
}

/**
 * Ephemeral in-memory adapter for tests and non-persistent contexts.
 */
export class InMemoryDemandQueueStorage implements DemandQueueStorageAdapter {
  private readonly items = new Map<string, QueuedDemandItem>();

  async loadAll(): Promise<QueuedDemandItem[]> {
    return Array.from(this.items.values()).map((item) => ({ ...item }));
  }

  async upsert(item: QueuedDemandItem): Promise<void> {
    this.items.set(item.id, { ...item });
  }

  async remove(id: string): Promise<void> {
    this.items.delete(id);
  }

  async clear(): Promise<void> {
    this.items.clear();
  }

  async count(): Promise<number> {
    return this.items.size;
  }
}

/**
 * Creates a SQLite-compatible storage adapter using parameterized SQL exclusively.
 */
export function createSqliteDemandQueueStorage(
  driver: SqliteDriverLike,
  tableName = DEFAULT_SQLITE_TABLE,
): DemandQueueStorageAdapter {
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(tableName)) {
    throw new Error(`Invalid SQLite table name: "${tableName}"`);
  }

  let initialized = false;
  const ensureTable = async () => {
    if (initialized) return;
    await driver.execute(
      `CREATE TABLE IF NOT EXISTS ${tableName} (id TEXT PRIMARY KEY, payload TEXT NOT NULL, created_at INTEGER NOT NULL, next_retry_at INTEGER NOT NULL, status TEXT NOT NULL)`,
    );
    initialized = true;
  };

  return {
    async loadAll() {
      await ensureTable();
      const rows = await driver.query<{ payload: string }>(
        `SELECT payload FROM ${tableName} ORDER BY created_at ASC`,
      );
      const parsed: QueuedDemandItem[] = [];
      for (const row of rows) {
        try {
          parsed.push(JSON.parse(row.payload) as QueuedDemandItem);
        } catch {
          // Skip malformed rows rather than breaking queue flush
        }
      }
      return parsed;
    },
    async upsert(item) {
      await ensureTable();
      await driver.execute(
        `INSERT OR REPLACE INTO ${tableName} (id, payload, created_at, next_retry_at, status) VALUES (?, ?, ?, ?, ?)`,
        [item.id, JSON.stringify(item), item.createdAt, item.nextRetryAt, item.status],
      );
    },
    async remove(id) {
      await ensureTable();
      await driver.execute(`DELETE FROM ${tableName} WHERE id = ?`, [id]);
    },
    async clear() {
      await ensureTable();
      await driver.execute(`DELETE FROM ${tableName}`);
    },
    async count() {
      await ensureTable();
      const rows = await driver.query<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM ${tableName}`);
      return Number(rows[0]?.cnt ?? 0);
    },
  };
}

/**
 * Creates a Hive / key-value box storage adapter.
 */
export function createKeyValueDemandQueueStorage(
  box: KeyValueBoxLike,
): DemandQueueStorageAdapter {
  return {
    async loadAll() {
      const values = await box.values();
      const items: QueuedDemandItem[] = [];
      for (const raw of values) {
        try {
          items.push(JSON.parse(raw) as QueuedDemandItem);
        } catch {
          // Skip unreadable entries
        }
      }
      return items.sort((a, b) => a.createdAt - b.createdAt);
    },
    async upsert(item) {
      await box.put(item.id, JSON.stringify(item));
    },
    async remove(id) {
      await box.delete(id);
    },
    async clear() {
      await box.clear();
    },
  };
}

export interface HttpDemandSenderOptions {
  baseUrl?: string;
  getAccessToken?: () => string | null | Promise<string | null>;
  shopperSession?: string;
  fetchImpl?: typeof fetch;
}

/**
 * Wires queued demand items to Makerverse's live HTTP endpoints:
 *  - `signal_interest` / `unsignal_interest` / `nfc_demand_tap` -> `POST /api/products/signal`
 *  - `notify_drop` -> `POST /api/drops/notify`
 */
export function createHttpDemandSender(options: HttpDemandSenderOptions = {}): DemandItemSender {
  const baseUrl = (options.baseUrl ?? "").replace(/\/+$/, "");
  const fetchFn = options.fetchImpl ?? globalThis.fetch;

  return async (item: QueuedDemandItem): Promise<DemandSendResult> => {
    if (!fetchFn) {
      return { ok: false, retryable: true, error: "Fetch API unavailable" };
    }

    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Accept: "application/json",
    };
    if (options.getAccessToken) {
      const token = await options.getAccessToken();
      if (token) headers.Authorization = `Bearer ${token}`;
    }
    if (options.shopperSession) {
      headers["x-shopper-session"] = options.shopperSession;
    }

    const isDropNotify = item.type === "notify_drop";
    const endpoint = isDropNotify ? "/api/drops/notify" : "/api/products/signal";
    const body = isDropNotify
      ? { batchId: item.batchId ?? item.productId, ...(item.email ? { email: item.email } : {}) }
      : {
          productId: item.productId,
          active: item.type === "unsignal_interest" ? false : (item.active ?? true),
        };

    try {
      const response = await fetchFn(`${baseUrl}${endpoint}`, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
      });

      if (response.ok) {
        return { ok: true, status: response.status };
      }

      const classified = classifyHttpFailure(response.status);
      return {
        ok: false,
        status: response.status,
        retryable: classified.retryable,
        authRequired: classified.authRequired,
        error: `HTTP ${response.status}`,
      };
    } catch (err) {
      return {
        ok: false,
        retryable: true,
        error: err instanceof Error ? err.message : "Network unavailable",
      };
    }
  };
}

/**
 * Offline-first demand signal queue with coalescing, exponential backoff, and auto-flush.
 */
export class OfflineDemandQueue {
  private readonly storage: DemandQueueStorageAdapter;
  private readonly sender?: DemandItemSender;
  private readonly maxQueueSize: number;
  private readonly overflowPolicy: OverflowPolicy;
  private readonly maxAttempts: number;
  private readonly baseBackoffMs: number;
  private readonly maxBackoffMs: number;
  private readonly jitterRandom?: () => number;
  private readonly clock: () => number;
  private readonly isOnline: () => boolean;
  private readonly onPermanentFailure?: (item: QueuedDemandItem) => void;
  private readonly onSynced?: (item: QueuedDemandItem) => void;
  private readonly onAuthRequired?: (item: QueuedDemandItem) => void;
  private readonly listeners = new Set<DemandQueueListener>();

  private activeFlush: Promise<DemandQueueFlushResult> | null = null;
  private autoFlushHandle: ReturnType<typeof setInterval> | null = null;

  constructor(options: OfflineDemandQueueOptions = {}) {
    this.storage = options.storage ?? new InMemoryDemandQueueStorage();
    this.sender = options.sender;
    this.maxQueueSize = Math.max(1, options.maxQueueSize ?? DEFAULT_MAX_QUEUE_SIZE);
    this.overflowPolicy = options.overflowPolicy ?? "drop_oldest";
    this.maxAttempts = Math.max(1, options.maxAttempts ?? DEFAULT_MAX_ATTEMPTS);
    this.baseBackoffMs = Math.max(100, options.baseBackoffMs ?? DEFAULT_BASE_BACKOFF_MS);
    this.maxBackoffMs = Math.max(this.baseBackoffMs, options.maxBackoffMs ?? DEFAULT_MAX_BACKOFF_MS);
    this.jitterRandom = options.jitterRandom;
    this.clock = options.clock ?? (() => Date.now());
    this.isOnline = options.isOnline ?? (() => true);
    this.onPermanentFailure = options.onPermanentFailure;
    this.onSynced = options.onSynced;
    this.onAuthRequired = options.onAuthRequired;
  }

  subscribe(listener: DemandQueueListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  async list(): Promise<QueuedDemandItem[]> {
    const items = await this.storage.loadAll();
    return items.sort((a, b) => a.createdAt - b.createdAt);
  }

  async getStats(): Promise<DemandQueueStats> {
    const items = await this.storage.loadAll();
    let pending = 0;
    let inFlight = 0;
    let failedPermanent = 0;
    for (const item of items) {
      if (item.status === "pending") pending += 1;
      else if (item.status === "in_flight") inFlight += 1;
      else failedPermanent += 1;
    }
    return { pending, inFlight, failedPermanent, total: items.length };
  }

  /**
   * Enqueues a demand action, coalescing repeated signal toggles for the same product
   * and deduplicating drop-notify signups for the same batch.
   */
  async enqueue(input: EnqueueDemandInput): Promise<QueuedDemandItem> {
    if (!input.productId || !input.productId.trim()) {
      throw new Error("OfflineDemandQueue.enqueue requires a non-empty productId");
    }

    const now = this.clock();
    const existingItems = await this.storage.loadAll();

    // Coalesce toggle intent for signal_interest / unsignal_interest on same product
    if (input.type === "signal_interest" || input.type === "unsignal_interest") {
      const match = existingItems.find(
        (i) =>
          i.status === "pending" &&
          i.productId === input.productId &&
          (i.type === "signal_interest" || i.type === "unsignal_interest"),
      );
      if (match) {
        const updated: QueuedDemandItem = {
          ...match,
          type: input.type,
          active: input.type === "signal_interest" ? (input.active ?? true) : false,
          signalStrength: input.signalStrength ?? match.signalStrength,
          metadata: input.metadata ?? match.metadata,
          updatedAt: now,
          nextRetryAt: now,
        };
        await this.storage.upsert(updated);
        await this.notifyListeners();
        return updated;
      }
    }

    // Deduplicate drop-launch notify requests for the same batch
    if (input.type === "notify_drop" && input.batchId) {
      const match = existingItems.find(
        (i) =>
          i.status === "pending" &&
          i.type === "notify_drop" &&
          i.batchId === input.batchId,
      );
      if (match) {
        return match;
      }
    }

    // Enforce queue capacity
    if (existingItems.length >= this.maxQueueSize) {
      if (this.overflowPolicy === "reject") {
        throw new Error(`Offline demand queue limit (${this.maxQueueSize}) reached`);
      }
      const sorted = [...existingItems].sort((a, b) => a.createdAt - b.createdAt);
      const evictCount = existingItems.length - this.maxQueueSize + 1;
      for (let i = 0; i < evictCount; i += 1) {
        await this.storage.remove(sorted[i].id);
      }
    }

    const record: QueuedDemandItem = {
      id: input.id ?? generateItemId(),
      type: input.type,
      productId: input.productId.trim(),
      batchId: input.batchId,
      active: input.type === "unsignal_interest" ? false : input.active,
      signalStrength: input.signalStrength,
      email: input.email,
      metadata: input.metadata,
      createdAt: now,
      updatedAt: now,
      attempts: 0,
      nextRetryAt: now,
      status: "pending",
    };

    await this.storage.upsert(record);
    await this.notifyListeners();
    return record;
  }

  async clear(): Promise<void> {
    await this.storage.clear();
    await this.notifyListeners();
  }

  /**
   * Flushes eligible pending items in FIFO order. Concurrent calls share the active flush.
   */
  flush(options: { force?: boolean; sender?: DemandItemSender } = {}): Promise<DemandQueueFlushResult> {
    if (this.activeFlush) {
      return this.activeFlush;
    }
    this.activeFlush = this.runFlush(options).finally(() => {
      this.activeFlush = null;
    });
    return this.activeFlush;
  }

  startAutoFlush(intervalMs = 10_000): void {
    this.stopAutoFlush();
    this.autoFlushHandle = setInterval(() => {
      void this.flush();
    }, Math.max(500, intervalMs));
  }

  stopAutoFlush(): void {
    if (this.autoFlushHandle) {
      clearInterval(this.autoFlushHandle);
      this.autoFlushHandle = null;
    }
  }

  private async runFlush(options: {
    force?: boolean;
    sender?: DemandItemSender;
  }): Promise<DemandQueueFlushResult> {
    const sender = options.sender ?? this.sender;
    const statsBefore = await this.getStats();

    if (!this.isOnline() && !options.force) {
      return {
        synced: 0,
        retried: 0,
        failedPermanent: 0,
        skipped: statsBefore.pending,
        remaining: statsBefore.total,
        pausedReason: "offline",
      };
    }

    if (!sender) {
      throw new Error("OfflineDemandQueue.flush requires a configured sender");
    }

    const now = this.clock();
    const items = await this.list();
    let synced = 0;
    let retried = 0;
    let failedPermanent = 0;
    let skipped = 0;
    let pausedReason: DemandQueueFlushResult["pausedReason"];

    for (const item of items) {
      if (item.status !== "pending") {
        skipped += 1;
        continue;
      }
      if (!options.force && item.nextRetryAt > now) {
        skipped += 1;
        continue;
      }

      const inFlightItem: QueuedDemandItem = { ...item, status: "in_flight", updatedAt: this.clock() };
      await this.storage.upsert(inFlightItem);

      let result: DemandSendResult;
      try {
        result = await sender(inFlightItem);
      } catch (err) {
        result = {
          ok: false,
          retryable: true,
          error: err instanceof Error ? err.message : "Network error",
        };
      }

      if (result.ok) {
        await this.storage.remove(item.id);
        synced += 1;
        this.onSynced?.(item);
        continue;
      }

      if (result.authRequired) {
        const reverted: QueuedDemandItem = {
          ...item,
          status: "pending",
          lastError: result.error ?? "Authentication required",
          updatedAt: this.clock(),
        };
        await this.storage.upsert(reverted);
        pausedReason = "auth_required";
        this.onAuthRequired?.(reverted);
        break;
      }

      const nextAttempts = item.attempts + 1;
      const shouldFailPermanently = result.retryable === false || nextAttempts >= this.maxAttempts;

      if (shouldFailPermanently) {
        const failedItem: QueuedDemandItem = {
          ...item,
          status: "failed_permanent",
          attempts: nextAttempts,
          lastError: result.error ?? "Permanent failure",
          updatedAt: this.clock(),
        };
        await this.storage.upsert(failedItem);
        failedPermanent += 1;
        this.onPermanentFailure?.(failedItem);
      } else {
        const backoff = computeBackoffMs(
          nextAttempts,
          this.baseBackoffMs,
          this.maxBackoffMs,
          this.jitterRandom,
        );
        const retryItem: QueuedDemandItem = {
          ...item,
          status: "pending",
          attempts: nextAttempts,
          nextRetryAt: this.clock() + backoff,
          lastError: result.error ?? "Retryable failure",
          updatedAt: this.clock(),
        };
        await this.storage.upsert(retryItem);
        retried += 1;
      }
    }

    const remainingStats = await this.getStats();
    await this.notifyListeners(remainingStats);
    return {
      synced,
      retried,
      failedPermanent,
      skipped,
      remaining: remainingStats.total,
      pausedReason,
    };
  }

  private async notifyListeners(precomputed?: DemandQueueStats): Promise<void> {
    if (this.listeners.size === 0) return;
    const stats = precomputed ?? (await this.getStats());
    for (const listener of this.listeners) {
      listener(stats);
    }
  }
}
