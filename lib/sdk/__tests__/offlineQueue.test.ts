// lib/sdk/__tests__/offlineQueue.test.ts
import { describe, it, expect, vi } from "vitest";
import {
  InMemoryDemandQueueStorage,
  OfflineDemandQueue,
  classifyHttpFailure,
  computeBackoffMs,
  createHttpDemandSender,
  createKeyValueDemandQueueStorage,
  createSqliteDemandQueueStorage,
  type KeyValueBoxLike,
  type SqliteDriverLike,
} from "../offlineQueue";

describe("OfflineDemandQueue & Storage Adapters", () => {
  it("coalesces signal toggles for the same product and deduplicates notify_drop", async () => {
    let now = 1_000;
    const queue = new OfflineDemandQueue({ clock: () => now });

    const first = await queue.enqueue({ type: "signal_interest", productId: "prod_001" });
    now += 100;
    const second = await queue.enqueue({ type: "unsignal_interest", productId: "prod_001" });
    expect(second.id).toBe(first.id);
    expect(second.type).toBe("unsignal_interest");
    expect(second.active).toBe(false);

    const drop1 = await queue.enqueue({
      type: "notify_drop",
      productId: "prod_002",
      batchId: "batch_42",
    });
    const drop2 = await queue.enqueue({
      type: "notify_drop",
      productId: "prod_002",
      batchId: "batch_42",
    });
    expect(drop2.id).toBe(drop1.id);

    const items = await queue.list();
    expect(items).toHaveLength(2);
  });

  it("enforces overflow policies drop_oldest and reject", async () => {
    let now = 100;
    const dropQueue = new OfflineDemandQueue({
      maxQueueSize: 2,
      overflowPolicy: "drop_oldest",
      clock: () => (now += 10),
    });

    await dropQueue.enqueue({ type: "nfc_demand_tap", productId: "p1" });
    await dropQueue.enqueue({ type: "nfc_demand_tap", productId: "p2" });
    await dropQueue.enqueue({ type: "nfc_demand_tap", productId: "p3" });

    const listed = await dropQueue.list();
    expect(listed.map((i) => i.productId)).toEqual(["p2", "p3"]);

    const rejectQueue = new OfflineDemandQueue({
      maxQueueSize: 1,
      overflowPolicy: "reject",
    });
    await rejectQueue.enqueue({ type: "nfc_demand_tap", productId: "p1" });
    await expect(
      rejectQueue.enqueue({ type: "nfc_demand_tap", productId: "p2" }),
    ).rejects.toThrow(/limit/);
  });

  it("flushes FIFO with exponential backoff, auth pause, and permanent failure classification", async () => {
    let now = 10_000;
    const queue = new OfflineDemandQueue({
      clock: () => now,
      baseBackoffMs: 1_000,
      maxBackoffMs: 8_000,
      maxAttempts: 2,
    });

    await queue.enqueue({ id: "i1", type: "signal_interest", productId: "p1" });
    await queue.enqueue({ id: "i2", type: "signal_interest", productId: "p2" });
    await queue.enqueue({ id: "i3", type: "signal_interest", productId: "p3" });

    const sender = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, status: 200 }) // i1 synced
      .mockResolvedValueOnce({ ok: false, status: 503, retryable: true, error: "HTTP 503" }) // i2 retry
      .mockResolvedValueOnce({ ok: false, status: 400, retryable: false, error: "HTTP 400" }); // i3 permanent

    const res1 = await queue.flush({ sender });
    expect(res1).toEqual({
      synced: 1,
      retried: 1,
      failedPermanent: 1,
      skipped: 0,
      remaining: 2,
      pausedReason: undefined,
    });

    // Before backoff elapses, i2 is skipped
    const resSkip = await queue.flush({ sender });
    expect(resSkip.skipped).toBe(2);

    // Advance past 1s backoff -> auth error pauses flush without dropping i2
    now += 1_500;
    sender.mockResolvedValueOnce({ ok: false, status: 401, authRequired: true, error: "HTTP 401" });
    const resAuth = await queue.flush({ sender });
    expect(resAuth.pausedReason).toBe("auth_required");
    expect((await queue.list()).find((i) => i.id === "i2")?.status).toBe("pending");

    // Backoff math check
    expect(computeBackoffMs(1, 1000, 8000)).toBe(1000);
    expect(computeBackoffMs(3, 1000, 8000)).toBe(4000);
    expect(computeBackoffMs(10, 1000, 8000)).toBe(8000);
    expect(classifyHttpFailure(401)).toEqual({ retryable: true, authRequired: true });
    expect(classifyHttpFailure(429)).toEqual({ retryable: true, authRequired: false });
    expect(classifyHttpFailure(422)).toEqual({ retryable: false, authRequired: false });
  });

  it("shares a single active flush promise under concurrent calls", async () => {
    let resolveSend!: () => void;
    let markStarted!: () => void;
    const started = new Promise<void>((r) => {
      markStarted = r;
    });
    const sender = vi.fn(
      () =>
        new Promise<{ ok: boolean }>((resolve) => {
          resolveSend = () => resolve({ ok: true });
          markStarted();
        }),
    );

    const queue = new OfflineDemandQueue({ sender });
    await queue.enqueue({ type: "signal_interest", productId: "p1" });

    const p1 = queue.flush();
    const p2 = queue.flush();
    expect(p1).toBe(p2);
    await started;
    resolveSend();
    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1.synced).toBe(1);
    expect(r2.synced).toBe(1);
    expect(sender).toHaveBeenCalledTimes(1);
  });

  it("supports SQLite parameterized adapter and Hive-style key-value box adapter", async () => {
    const executed: Array<{ sql: string; params?: unknown[] }> = [];
    const rows = new Map<string, { payload: string }>();
    const driver: SqliteDriverLike = {
      execute: async (sql, params) => {
        executed.push({ sql, params });
        if (sql.startsWith("INSERT OR REPLACE")) {
          rows.set(String(params?.[0]), { payload: String(params?.[1]) });
        } else if (sql.startsWith("DELETE FROM") && params?.length) {
          rows.delete(String(params[0]));
        } else if (sql.startsWith("DELETE FROM")) {
          rows.clear();
        }
      },
      query: async <T,>(sql: string) => {
        if (sql.includes("COUNT(*)")) return [{ cnt: rows.size }] as T[];
        return Array.from(rows.values()) as T[];
      },
    };

    const sqliteStorage = createSqliteDemandQueueStorage(driver);
    const sqliteQueue = new OfflineDemandQueue({ storage: sqliteStorage });
    const item = await sqliteQueue.enqueue({ type: "signal_interest", productId: "sql_p1" });
    expect(executed.some((e) => e.sql.includes("VALUES (?, ?, ?, ?, ?)"))).toBe(true);
    expect(await sqliteStorage.count?.()).toBe(1);
    expect((await sqliteQueue.list())[0].id).toBe(item.id);
    await sqliteStorage.remove(item.id);
    expect(await sqliteStorage.count?.()).toBe(0);

    expect(() => createSqliteDemandQueueStorage(driver, "bad; DROP TABLE x")).toThrow(/Invalid/);

    const kvMap = new Map<string, string>();
    const box: KeyValueBoxLike = {
      get: (k) => kvMap.get(k) ?? null,
      put: (k, v) => {
        kvMap.set(k, v);
      },
      delete: (k) => {
        kvMap.delete(k);
      },
      values: () => kvMap.values(),
      clear: () => kvMap.clear(),
    };

    const hiveQueue = new OfflineDemandQueue({
      storage: createKeyValueDemandQueueStorage(box),
    });
    await hiveQueue.enqueue({ type: "notify_drop", productId: "hive_p1", batchId: "b1" });
    expect((await hiveQueue.list())[0].batchId).toBe("b1");
    await hiveQueue.clear();
    expect(await hiveQueue.list()).toHaveLength(0);
  });

  it("skips flush when offline unless force=true and wires HTTP endpoints", async () => {
    let online = false;
    const mockFetch = vi.fn().mockResolvedValue({ ok: true, status: 200 });
    const sender = createHttpDemandSender({
      baseUrl: "https://makerverse-stag.sunshade.icu",
      getAccessToken: () => "tok-abc",
      fetchImpl: mockFetch as unknown as typeof fetch,
    });

    const queue = new OfflineDemandQueue({
      storage: new InMemoryDemandQueueStorage(),
      sender,
      isOnline: () => online,
    });

    await queue.enqueue({ type: "signal_interest", productId: "prod_001" });
    await queue.enqueue({ type: "notify_drop", productId: "prod_002", batchId: "batch_9" });

    const offlineRes = await queue.flush();
    expect(offlineRes.pausedReason).toBe("offline");
    expect(mockFetch).not.toHaveBeenCalled();

    online = true;
    const onlineRes = await queue.flush();
    expect(onlineRes.synced).toBe(2);
    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(mockFetch).toHaveBeenNthCalledWith(
      1,
      "https://makerverse-stag.sunshade.icu/api/products/signal",
      expect.objectContaining({ method: "POST" }),
    );
    expect(mockFetch).toHaveBeenNthCalledWith(
      2,
      "https://makerverse-stag.sunshade.icu/api/drops/notify",
      expect.objectContaining({ method: "POST" }),
    );
  });
});
