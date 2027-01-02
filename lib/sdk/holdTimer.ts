// lib/sdk/holdTimer.ts
/**
 * Makerverse Headless 600s Reservation Timer & Heartbeat Controller
 *
 * Framework-agnostic countdown state machine for cart reservation holds.
 * Runs in browsers, React/Next.js, React Native, or Node without DOM coupling.
 * Supports periodic backend heartbeat polling, server TTL reconciliation,
 * and lifecycle callbacks for `onPaymentFailed`, `onHoldExpired`, and `onPaymentRetry`.
 */

export const DEFAULT_HOLD_DURATION_SECONDS = 600;
export const DEFAULT_HOLD_DURATION_MS = DEFAULT_HOLD_DURATION_SECONDS * 1000;
export const DEFAULT_HEARTBEAT_INTERVAL_MS = 15_000;
export const DEFAULT_TICK_INTERVAL_MS = 250;
export const DEFAULT_WARNING_THRESHOLD_MS = 180_000;
export const DEFAULT_CRITICAL_THRESHOLD_MS = 60_000;
export const DEFAULT_MAX_PAYMENT_RETRIES = 3;

export type SdkHoldState = "ACTIVE_HOLD" | "PAYMENT_RETRYING" | "EXPIRED_RELEASE" | "FULFILLED";

export type HoldTimerStatus =
  | "idle"
  | "active"
  | "payment_retrying"
  | "payment_failed"
  | "expired"
  | "fulfilled"
  | "released"
  | "cancelled";

export type HoldUrgency = "normal" | "warning" | "critical" | "expired";

export interface HoldHeartbeatSnapshot {
  holdId: string;
  state: SdkHoldState;
  expiresAt: number;
  remainingTtlMs: number;
  retryCount?: number;
  paymentFailed?: boolean;
  failureReason?: string;
  lastAttemptAt?: number;
}

export type HoldHeartbeatFetcher = (
  holdId: string,
  signal?: AbortSignal,
) => Promise<HoldHeartbeatSnapshot | null>;

export interface HoldPaymentEvent {
  holdId: string;
  reason?: string;
  retryCount: number;
  maxRetries: number;
  expiresAt: number;
  remainingMs: number;
  timestamp: number;
}

export interface HoldTimerSnapshot {
  holdId: string;
  status: HoldTimerStatus;
  urgency: HoldUrgency;
  createdAt: number;
  expiresAt: number;
  durationMs: number;
  remainingMs: number;
  elapsedMs: number;
  /** Fraction remaining in [0, 1]. */
  progress: number;
  /** Formatted MM:SS string. */
  formatted: string;
  retryCount: number;
  maxRetries: number;
  lastSyncedAt: number | null;
  isRunning: boolean;
  isTerminal: boolean;
}

export interface HoldTimerCallbacks {
  onTick?: (snapshot: HoldTimerSnapshot) => void;
  onUrgencyChange?: (urgency: HoldUrgency, snapshot: HoldTimerSnapshot) => void;
  onHeartbeat?: (heartbeat: HoldHeartbeatSnapshot, snapshot: HoldTimerSnapshot) => void;
  onHeartbeatError?: (error: unknown, consecutiveErrors: number) => void;
  onPaymentFailed?: (event: HoldPaymentEvent) => void;
  onHoldExpired?: (snapshot: HoldTimerSnapshot) => void;
  onPaymentRetry?: (event: HoldPaymentEvent) => void;
  onStateChange?: (
    status: HoldTimerStatus,
    previousStatus: HoldTimerStatus,
    snapshot: HoldTimerSnapshot,
  ) => void;
}

export interface HoldTimerControllerOptions {
  holdId: string;
  createdAt?: number;
  expiresAt?: number;
  durationMs?: number;
  tickIntervalMs?: number;
  /** Set to 0 to disable automatic heartbeat polling. */
  heartbeatIntervalMs?: number;
  heartbeatFetcher?: HoldHeartbeatFetcher;
  warningThresholdMs?: number;
  criticalThresholdMs?: number;
  maxRetries?: number;
  retryCount?: number;
  initialStatus?: HoldTimerStatus;
  /** Injectable clock (Unix ms) for deterministic testing. */
  clock?: () => number;
  callbacks?: HoldTimerCallbacks;
}

export type HoldTimerListener = (snapshot: HoldTimerSnapshot) => void;

const TERMINAL_STATUSES: ReadonlySet<HoldTimerStatus> = new Set([
  "expired",
  "fulfilled",
  "released",
  "cancelled",
]);

export function formatHoldRemaining(remainingMs: number): string {
  if (!Number.isFinite(remainingMs) || remainingMs <= 0) return "00:00";
  const totalSeconds = Math.floor(remainingMs / 1000);
  const minutes = Math.floor(totalSeconds / 60)
    .toString()
    .padStart(2, "0");
  const seconds = (totalSeconds % 60).toString().padStart(2, "0");
  return `${minutes}:${seconds}`;
}

export function computeHoldUrgency(
  remainingMs: number,
  warningThresholdMs = DEFAULT_WARNING_THRESHOLD_MS,
  criticalThresholdMs = DEFAULT_CRITICAL_THRESHOLD_MS,
): HoldUrgency {
  if (!Number.isFinite(remainingMs) || remainingMs <= 0) return "expired";
  if (remainingMs < criticalThresholdMs) return "critical";
  if (remainingMs < warningThresholdMs) return "warning";
  return "normal";
}

export interface HttpHeartbeatFetcherOptions {
  baseUrl?: string;
  getAccessToken?: () => string | null | Promise<string | null>;
  shopperSession?: string;
  fetchImpl?: typeof fetch;
}

/**
 * Creates a heartbeat fetcher bound to Makerverse's `GET /api/holds?holdId=...` endpoint.
 */
export function createHttpHoldHeartbeatFetcher(
  options: HttpHeartbeatFetcherOptions = {},
): HoldHeartbeatFetcher {
  const baseUrl = (options.baseUrl ?? "").replace(/\/+$/, "");
  const fetchFn = options.fetchImpl ?? globalThis.fetch;

  return async (holdId: string, signal?: AbortSignal): Promise<HoldHeartbeatSnapshot | null> => {
    if (!fetchFn) {
      throw new Error("No fetch implementation available for hold heartbeat polling");
    }

    const headers: Record<string, string> = { Accept: "application/json" };
    if (options.getAccessToken) {
      const token = await options.getAccessToken();
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
    }
    if (options.shopperSession) {
      headers["x-shopper-session"] = options.shopperSession;
    }

    const url = `${baseUrl}/api/holds?holdId=${encodeURIComponent(holdId)}`;
    const response = await fetchFn(url, { method: "GET", headers, signal });

    if (response.status === 404) {
      return null;
    }

    if (!response.ok) {
      throw new Error(`Hold heartbeat failed with HTTP ${response.status}`);
    }

    const data = (await response.json()) as {
      hold?: {
        holdId?: string;
        state?: SdkHoldState;
        expiresAt?: number;
        retryCount?: number;
        metadata?: Record<string, unknown>;
      } | null;
      remainingTtlMs?: number;
    };

    if (!data?.hold) {
      return null;
    }

    const meta = data.hold.metadata;
    return {
      holdId: data.hold.holdId ?? holdId,
      state: data.hold.state ?? "ACTIVE_HOLD",
      expiresAt: typeof data.hold.expiresAt === "number" ? data.hold.expiresAt : 0,
      remainingTtlMs: typeof data.remainingTtlMs === "number" ? data.remainingTtlMs : -1,
      retryCount: typeof data.hold.retryCount === "number" ? data.hold.retryCount : 0,
      paymentFailed: Boolean(meta?.paymentFailed),
      failureReason: typeof meta?.failureReason === "string" ? meta.failureReason : undefined,
      lastAttemptAt: typeof meta?.lastAttemptAt === "number" ? meta.lastAttemptAt : undefined,
    };
  };
}

/**
 * Headless 600-second cart-hold countdown and heartbeat controller.
 */
export class HoldTimerController {
  readonly holdId: string;
  private readonly clock: () => number;
  private readonly tickIntervalMs: number;
  private readonly heartbeatIntervalMs: number;
  private readonly heartbeatFetcher?: HoldHeartbeatFetcher;
  private readonly warningThresholdMs: number;
  private readonly criticalThresholdMs: number;
  private readonly maxRetries: number;
  private readonly callbacks: HoldTimerCallbacks;
  private readonly listeners = new Set<HoldTimerListener>();

  private createdAt: number;
  private expiresAt: number;
  private durationMs: number;
  private status: HoldTimerStatus;
  private urgency: HoldUrgency;
  private retryCount: number;
  private lastSyncedAt: number | null = null;
  private consecutiveHeartbeatErrors = 0;

  private tickHandle: ReturnType<typeof setInterval> | null = null;
  private heartbeatHandle: ReturnType<typeof setInterval> | null = null;
  private heartbeatAbort: AbortController | null = null;
  private heartbeatInFlight = false;
  private hasEmittedExpired = false;
  private disposed = false;

  constructor(options: HoldTimerControllerOptions) {
    if (!options.holdId || !options.holdId.trim()) {
      throw new Error("HoldTimerController requires a non-empty holdId");
    }

    this.holdId = options.holdId.trim();
    this.clock = options.clock ?? (() => Date.now());
    const now = this.clock();

    this.durationMs = Math.max(1000, options.durationMs ?? DEFAULT_HOLD_DURATION_MS);
    this.createdAt = options.createdAt ?? now;
    this.expiresAt = options.expiresAt ?? this.createdAt + this.durationMs;
    if (options.expiresAt !== undefined && options.durationMs === undefined) {
      this.durationMs = Math.max(1, this.expiresAt - this.createdAt);
    }

    this.tickIntervalMs = Math.max(50, options.tickIntervalMs ?? DEFAULT_TICK_INTERVAL_MS);
    this.heartbeatIntervalMs = Math.max(
      0,
      options.heartbeatIntervalMs ?? DEFAULT_HEARTBEAT_INTERVAL_MS,
    );
    this.heartbeatFetcher = options.heartbeatFetcher;
    this.warningThresholdMs = options.warningThresholdMs ?? DEFAULT_WARNING_THRESHOLD_MS;
    this.criticalThresholdMs = options.criticalThresholdMs ?? DEFAULT_CRITICAL_THRESHOLD_MS;
    this.maxRetries = Math.max(0, options.maxRetries ?? DEFAULT_MAX_PAYMENT_RETRIES);
    this.retryCount = Math.max(0, options.retryCount ?? 0);
    this.callbacks = options.callbacks ?? {};

    const initialRemaining = Math.max(0, this.expiresAt - now);
    this.status = options.initialStatus ?? (initialRemaining > 0 ? "idle" : "expired");
    this.urgency = computeHoldUrgency(
      initialRemaining,
      this.warningThresholdMs,
      this.criticalThresholdMs,
    );
    if (this.status === "expired") {
      this.hasEmittedExpired = true;
    }
  }

  start(): void {
    if (this.disposed || this.isTerminal()) return;

    const remaining = Math.max(0, this.expiresAt - this.clock());
    if (remaining <= 0) {
      this.transitionToExpired();
      return;
    }

    if (this.status === "idle") {
      this.setStatus("active");
    }

    if (!this.tickHandle) {
      this.tickHandle = setInterval(() => this.handleTick(), this.tickIntervalMs);
    }

    if (this.heartbeatFetcher && this.heartbeatIntervalMs > 0 && !this.heartbeatHandle) {
      this.heartbeatHandle = setInterval(() => {
        void this.syncNow();
      }, this.heartbeatIntervalMs);
    }

    this.emitSnapshot();
  }

  pause(): void {
    this.clearTimers();
    this.emitSnapshot();
  }

  resume(): void {
    if (this.disposed || this.isTerminal()) return;
    this.start();
  }

  stop(): void {
    this.clearTimers();
    if (!this.isTerminal() && this.status !== "idle") {
      this.setStatus("cancelled");
    } else {
      this.emitSnapshot();
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.clearTimers();
    this.listeners.clear();
  }

  isTerminal(): boolean {
    return TERMINAL_STATUSES.has(this.status);
  }

  isRunning(): boolean {
    return this.tickHandle !== null && !this.disposed && !this.isTerminal();
  }

  getSnapshot(): HoldTimerSnapshot {
    const now = this.clock();
    const remainingMs = this.isTerminal() ? 0 : Math.max(0, this.expiresAt - now);
    const total = Math.max(1, this.expiresAt - this.createdAt);
    const elapsedMs = Math.max(0, Math.min(total, total - remainingMs));
    const progress = this.isTerminal() ? 0 : Math.max(0, Math.min(1, remainingMs / total));
    const urgency = this.isTerminal()
      ? "expired"
      : computeHoldUrgency(remainingMs, this.warningThresholdMs, this.criticalThresholdMs);

    return {
      holdId: this.holdId,
      status: this.status,
      urgency,
      createdAt: this.createdAt,
      expiresAt: this.expiresAt,
      durationMs: this.durationMs,
      remainingMs,
      elapsedMs,
      progress,
      formatted: formatHoldRemaining(remainingMs),
      retryCount: this.retryCount,
      maxRetries: this.maxRetries,
      lastSyncedAt: this.lastSyncedAt,
      isRunning: this.isRunning(),
      isTerminal: this.isTerminal(),
    };
  }

  subscribe(listener: HoldTimerListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /**
   * Triggers an immediate backend heartbeat poll if a fetcher is configured.
   */
  async syncNow(): Promise<HoldHeartbeatSnapshot | null> {
    if (this.disposed || this.isTerminal() || !this.heartbeatFetcher || this.heartbeatInFlight) {
      return null;
    }

    this.heartbeatInFlight = true;
    const abortController = new AbortController();
    this.heartbeatAbort = abortController;

    try {
      const heartbeat = await this.heartbeatFetcher(this.holdId, abortController.signal);
      if (this.disposed || abortController.signal.aborted) return null;

      this.consecutiveHeartbeatErrors = 0;
      this.syncServerHold(heartbeat);
      return heartbeat;
    } catch (error) {
      if (this.disposed || abortController.signal.aborted) return null;
      this.consecutiveHeartbeatErrors += 1;
      this.callbacks.onHeartbeatError?.(error, this.consecutiveHeartbeatErrors);
      return null;
    } finally {
      this.heartbeatInFlight = false;
      if (this.heartbeatAbort === abortController) {
        this.heartbeatAbort = null;
      }
    }
  }

  /**
   * Reconciles local timer state with an authoritative server hold snapshot
   * (from polling or push stream events).
   */
  syncServerHold(heartbeat: HoldHeartbeatSnapshot | null): void {
    if (this.disposed || this.isTerminal()) return;

    this.lastSyncedAt = this.clock();

    if (!heartbeat) {
      this.transitionToExpired();
      return;
    }

    if (heartbeat.expiresAt > 0) {
      this.expiresAt = heartbeat.expiresAt;
    } else if (heartbeat.remainingTtlMs > 0) {
      this.expiresAt = this.lastSyncedAt + heartbeat.remainingTtlMs;
    }

    const previousRetryCount = this.retryCount;
    if (typeof heartbeat.retryCount === "number" && heartbeat.retryCount >= 0) {
      this.retryCount = heartbeat.retryCount;
    }

    const snapshot = this.getSnapshot();
    this.callbacks.onHeartbeat?.(heartbeat, snapshot);

    if (heartbeat.state === "FULFILLED") {
      this.markFulfilled();
      return;
    }

    if (heartbeat.state === "EXPIRED_RELEASE" || heartbeat.remainingTtlMs <= 0) {
      this.transitionToExpired();
      return;
    }

    if (heartbeat.paymentFailed) {
      this.reportPaymentFailed(heartbeat.failureReason);
      return;
    }

    if (heartbeat.state === "PAYMENT_RETRYING") {
      const enteredRetry = this.status !== "payment_retrying" || this.retryCount > previousRetryCount;
      this.setStatus("payment_retrying");
      if (enteredRetry) {
        this.callbacks.onPaymentRetry?.(this.buildPaymentEvent(heartbeat.failureReason));
      }
      this.emitSnapshot();
      return;
    }

    if (this.status !== "active" && this.status !== "idle") {
      this.setStatus("active");
    }
    this.checkUrgencyTransition();
    this.emitSnapshot();
  }

  /**
   * Records a client- or server-side payment failure without prematurely expiring the hold.
   */
  reportPaymentFailed(reason?: string): void {
    if (this.disposed || this.isTerminal()) return;
    this.setStatus("payment_failed");
    this.callbacks.onPaymentFailed?.(this.buildPaymentEvent(reason));
    this.emitSnapshot();
  }

  /**
   * Enters a payment retry window and optionally extends the reservation deadline.
   * Falls back to `reportPaymentFailed` when `maxRetries` is exceeded.
   */
  retryPayment(extendedExpiresAt?: number, reason?: string): boolean {
    if (this.disposed || this.isTerminal()) return false;

    if (this.retryCount >= this.maxRetries) {
      this.reportPaymentFailed(reason ?? "Maximum payment retry attempts exceeded");
      return false;
    }

    this.retryCount += 1;
    if (extendedExpiresAt !== undefined && extendedExpiresAt > this.expiresAt) {
      this.expiresAt = extendedExpiresAt;
      this.durationMs = Math.max(this.durationMs, this.expiresAt - this.createdAt);
    }

    this.setStatus("payment_retrying");
    this.checkUrgencyTransition();
    this.callbacks.onPaymentRetry?.(this.buildPaymentEvent(reason));
    this.emitSnapshot();
    return true;
  }

  markFulfilled(): void {
    if (this.disposed || this.isTerminal()) return;
    this.clearTimers();
    this.setStatus("fulfilled");
    this.emitSnapshot();
  }

  markReleased(): void {
    if (this.disposed || this.isTerminal()) return;
    this.clearTimers();
    this.setStatus("released");
    this.emitSnapshot();
  }

  private handleTick(): void {
    if (this.disposed || this.isTerminal()) return;

    const remaining = Math.max(0, this.expiresAt - this.clock());
    if (remaining <= 0) {
      this.transitionToExpired();
      return;
    }

    this.checkUrgencyTransition();
    const snapshot = this.getSnapshot();
    this.callbacks.onTick?.(snapshot);
    this.notifyListeners(snapshot);
  }

  private transitionToExpired(): void {
    this.clearTimers();
    this.setStatus("expired");
    this.urgency = "expired";
    const snapshot = this.getSnapshot();

    if (!this.hasEmittedExpired) {
      this.hasEmittedExpired = true;
      this.callbacks.onHoldExpired?.(snapshot);
    }
    this.notifyListeners(snapshot);
  }

  private setStatus(nextStatus: HoldTimerStatus): void {
    const previous = this.status;
    if (previous === nextStatus) return;
    this.status = nextStatus;
    this.callbacks.onStateChange?.(nextStatus, previous, this.getSnapshot());
  }

  private checkUrgencyTransition(): void {
    const remaining = this.isTerminal() ? 0 : Math.max(0, this.expiresAt - this.clock());
    const nextUrgency = computeHoldUrgency(
      remaining,
      this.warningThresholdMs,
      this.criticalThresholdMs,
    );
    if (nextUrgency !== this.urgency) {
      this.urgency = nextUrgency;
      this.callbacks.onUrgencyChange?.(nextUrgency, this.getSnapshot());
    }
  }

  private buildPaymentEvent(reason?: string): HoldPaymentEvent {
    const now = this.clock();
    return {
      holdId: this.holdId,
      reason,
      retryCount: this.retryCount,
      maxRetries: this.maxRetries,
      expiresAt: this.expiresAt,
      remainingMs: Math.max(0, this.expiresAt - now),
      timestamp: now,
    };
  }

  private emitSnapshot(): void {
    const snapshot = this.getSnapshot();
    this.callbacks.onTick?.(snapshot);
    this.notifyListeners(snapshot);
  }

  private notifyListeners(snapshot: HoldTimerSnapshot): void {
    for (const listener of this.listeners) {
      listener(snapshot);
    }
  }

  private clearTimers(): void {
    if (this.tickHandle) {
      clearInterval(this.tickHandle);
      this.tickHandle = null;
    }
    if (this.heartbeatHandle) {
      clearInterval(this.heartbeatHandle);
      this.heartbeatHandle = null;
    }
    if (this.heartbeatAbort) {
      this.heartbeatAbort.abort();
      this.heartbeatAbort = null;
    }
  }
}
