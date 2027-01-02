// lib/sdk/__tests__/holdTimer.test.ts
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  DEFAULT_HOLD_DURATION_MS,
  DEFAULT_HOLD_DURATION_SECONDS,
  HoldTimerController,
  computeHoldUrgency,
  createHttpHoldHeartbeatFetcher,
  formatHoldRemaining,
  type HoldHeartbeatSnapshot,
} from "../holdTimer";

describe("HoldTimerController (600s Headless Reservation Timer)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-06-01T12:00:00.000Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("defaults to a 600-second countdown and formats MM:SS cleanly", () => {
    expect(DEFAULT_HOLD_DURATION_SECONDS).toBe(600);
    expect(DEFAULT_HOLD_DURATION_MS).toBe(600_000);
    expect(formatHoldRemaining(600_000)).toBe("10:00");
    expect(formatHoldRemaining(65_000)).toBe("01:05");
    expect(formatHoldRemaining(0)).toBe("00:00");
    expect(formatHoldRemaining(-500)).toBe("00:00");

    const controller = new HoldTimerController({ holdId: "hold-600" });
    const snap = controller.getSnapshot();
    expect(snap.durationMs).toBe(600_000);
    expect(snap.remainingMs).toBe(600_000);
    expect(snap.formatted).toBe("10:00");
    expect(snap.urgency).toBe("normal");
    expect(snap.status).toBe("idle");
    controller.dispose();
  });

  it("transitions urgency normal -> warning -> critical -> expired and fires onHoldExpired once", () => {
    const urgencies: string[] = [];
    const onHoldExpired = vi.fn();
    const listener = vi.fn();

    const controller = new HoldTimerController({
      holdId: "hold-urgency",
      tickIntervalMs: 1000,
      heartbeatIntervalMs: 0,
      callbacks: {
        onUrgencyChange: (u) => urgencies.push(u),
        onHoldExpired,
      },
    });
    const unsub = controller.subscribe(listener);

    controller.start();
    expect(controller.getSnapshot().status).toBe("active");

    // 7m01s elapsed -> 2m59s remaining (warning)
    vi.advanceTimersByTime(421_000);
    expect(controller.getSnapshot().urgency).toBe("warning");

    // 2m01s more -> 58s remaining (critical)
    vi.advanceTimersByTime(121_000);
    expect(controller.getSnapshot().urgency).toBe("critical");

    // Advance past expiration
    vi.advanceTimersByTime(65_000);
    expect(controller.getSnapshot().status).toBe("expired");
    expect(controller.getSnapshot().remainingMs).toBe(0);
    expect(controller.getSnapshot().isTerminal).toBe(true);
    expect(urgencies).toEqual(["warning", "critical"]);
    expect(onHoldExpired).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalled();

    // Extra time does not re-emit expiration
    vi.advanceTimersByTime(10_000);
    expect(onHoldExpired).toHaveBeenCalledTimes(1);

    unsub();
    controller.dispose();
  });

  it("computes urgency thresholds accurately", () => {
    expect(computeHoldUrgency(200_000)).toBe("normal");
    expect(computeHoldUrgency(179_999)).toBe("warning");
    expect(computeHoldUrgency(59_999)).toBe("critical");
    expect(computeHoldUrgency(0)).toBe("expired");
  });

  it("reconciles backend heartbeat polling and handles payment retry extensions", async () => {
    const startMs = Date.now();
    const responses: Array<HoldHeartbeatSnapshot | null> = [
      {
        holdId: "hold-hb",
        state: "PAYMENT_RETRYING",
        expiresAt: startMs + 900_000,
        remainingTtlMs: 885_000,
        retryCount: 1,
        failureReason: "3ds_challenge_required",
      },
      {
        holdId: "hold-hb",
        state: "ACTIVE_HOLD",
        expiresAt: startMs + 900_000,
        remainingTtlMs: 870_000,
        retryCount: 1,
      },
      null, // evicted/expired on server
    ];

    const fetcher = vi.fn(async () => responses.shift() ?? null);
    const onPaymentRetry = vi.fn();
    const onHeartbeat = vi.fn();
    const onHoldExpired = vi.fn();

    const controller = new HoldTimerController({
      holdId: "hold-hb",
      heartbeatIntervalMs: 15_000,
      tickIntervalMs: 1000,
      heartbeatFetcher: fetcher,
      callbacks: { onPaymentRetry, onHeartbeat, onHoldExpired },
    });

    controller.start();

    await vi.advanceTimersByTimeAsync(15_000);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(onHeartbeat).toHaveBeenCalledTimes(1);
    expect(onPaymentRetry).toHaveBeenCalledTimes(1);
    expect(onPaymentRetry.mock.calls[0][0]).toMatchObject({
      holdId: "hold-hb",
      retryCount: 1,
      reason: "3ds_challenge_required",
    });
    expect(controller.getSnapshot().status).toBe("payment_retrying");
    expect(controller.getSnapshot().expiresAt).toBe(startMs + 900_000);

    await vi.advanceTimersByTimeAsync(15_000);
    expect(controller.getSnapshot().status).toBe("active");

    await vi.advanceTimersByTimeAsync(15_000);
    expect(controller.getSnapshot().status).toBe("expired");
    expect(onHoldExpired).toHaveBeenCalledTimes(1);
    controller.dispose();
  });

  it("handles onPaymentFailed, onPaymentRetry, and maxRetries guard", () => {
    const onPaymentFailed = vi.fn();
    const onPaymentRetry = vi.fn();
    const now = Date.now();

    const controller = new HoldTimerController({
      holdId: "hold-pay",
      maxRetries: 2,
      heartbeatIntervalMs: 0,
      callbacks: { onPaymentFailed, onPaymentRetry },
    });
    controller.start();

    controller.reportPaymentFailed("card_declined");
    expect(controller.getSnapshot().status).toBe("payment_failed");
    expect(onPaymentFailed).toHaveBeenCalledTimes(1);
    expect(onPaymentFailed.mock.calls[0][0].reason).toBe("card_declined");

    expect(controller.retryPayment(now + 720_000, "retry_1")).toBe(true);
    expect(controller.retryPayment(now + 840_000, "retry_2")).toBe(true);
    expect(onPaymentRetry).toHaveBeenCalledTimes(2);
    expect(controller.getSnapshot().retryCount).toBe(2);
    expect(controller.getSnapshot().expiresAt).toBe(now + 840_000);

    // 3rd attempt exceeds maxRetries -> triggers onPaymentFailed
    expect(controller.retryPayment(now + 900_000)).toBe(false);
    expect(onPaymentFailed).toHaveBeenCalledTimes(2);
    expect(controller.getSnapshot().status).toBe("payment_failed");
    controller.dispose();
  });

  it("tolerates transient heartbeat errors without killing the countdown", async () => {
    const onHeartbeatError = vi.fn();
    const fetcher = vi.fn(async () => {
      throw new Error("network blip");
    });

    const controller = new HoldTimerController({
      holdId: "hold-err",
      heartbeatIntervalMs: 5000,
      tickIntervalMs: 1000,
      heartbeatFetcher: fetcher,
      callbacks: { onHeartbeatError },
    });
    controller.start();

    await vi.advanceTimersByTimeAsync(10_000);
    expect(onHeartbeatError).toHaveBeenCalledTimes(2);
    expect(onHeartbeatError).toHaveBeenLastCalledWith(expect.any(Error), 2);
    expect(controller.getSnapshot().status).toBe("active");
    expect(controller.getSnapshot().remainingMs).toBe(590_000);
    controller.dispose();
  });

  it("wires createHttpHoldHeartbeatFetcher to GET /api/holds with auth headers and 404 handling", async () => {
    const mockFetch = vi.fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          hold: {
            holdId: "hold-http",
            state: "ACTIVE_HOLD",
            expiresAt: 1_800_000_000_000,
            retryCount: 0,
          },
          remainingTtlMs: 450_000,
        }),
      })
      .mockResolvedValueOnce({ ok: false, status: 404 });

    const fetcher = createHttpHoldHeartbeatFetcher({
      baseUrl: "https://makerverse-stag.sunshade.icu",
      getAccessToken: async () => "tok-123",
      shopperSession: "sess-abc",
      fetchImpl: mockFetch as unknown as typeof fetch,
    });

    const snap = await fetcher("hold-http");
    expect(snap).toMatchObject({
      holdId: "hold-http",
      state: "ACTIVE_HOLD",
      remainingTtlMs: 450_000,
    });
    expect(mockFetch).toHaveBeenCalledWith(
      "https://makerverse-stag.sunshade.icu/api/holds?holdId=hold-http",
      expect.objectContaining({
        method: "GET",
        headers: expect.objectContaining({
          Authorization: "Bearer tok-123",
          "x-shopper-session": "sess-abc",
        }),
      }),
    );

    const missing = await fetcher("hold-http");
    expect(missing).toBeNull();
  });

  it("supports pause, resume, markFulfilled, and markReleased", () => {
    const controller = new HoldTimerController({
      holdId: "hold-ctrl",
      heartbeatIntervalMs: 0,
      tickIntervalMs: 1000,
    });
    controller.start();
    controller.pause();
    expect(controller.getSnapshot().isRunning).toBe(false);

    controller.resume();
    expect(controller.getSnapshot().isRunning).toBe(true);

    controller.markFulfilled();
    expect(controller.getSnapshot().status).toBe("fulfilled");
    expect(controller.getSnapshot().isTerminal).toBe(true);
    controller.markReleased(); // ignored once terminal
    expect(controller.getSnapshot().status).toBe("fulfilled");
    controller.dispose();
  });
});
