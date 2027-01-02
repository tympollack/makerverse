// lib/version/dart/hold_timer.dart
part of makerverse_sdk;

/// Default reservation hold duration (600 seconds / 10 minutes).
const int kDefaultHoldDurationSeconds = 600;
const int kDefaultHoldDurationMs = 600000;
const int kDefaultHeartbeatIntervalMs = 15000;
const int kDefaultWarningThresholdMs = 180000;
const int kDefaultCriticalThresholdMs = 60000;
const int kDefaultMaxPaymentRetries = 3;

/// Lifecycle state for a headless reservation hold timer.
enum HoldTimerStatus {
  idle,
  active,
  paymentRetrying,
  paymentFailed,
  expired,
  fulfilled,
  released,
  cancelled,
}

/// Urgency tier derived from remaining hold time.
enum HoldUrgency { normal, warning, critical, expired }

/// Backend hold state mirrored from Makerverse Redis holds.
enum SdkHoldState { activeHold, paymentRetrying, expiredRelease, fulfilled }

/// Authoritative server snapshot returned by heartbeat polling or push streams.
class HoldHeartbeatSnapshot {
  final String holdId;
  final SdkHoldState state;
  final int expiresAt;
  final int remainingTtlMs;
  final int retryCount;
  final bool paymentFailed;
  final String? failureReason;

  const HoldHeartbeatSnapshot({
    required this.holdId,
    required this.state,
    required this.expiresAt,
    required this.remainingTtlMs,
    this.retryCount = 0,
    this.paymentFailed = false,
    this.failureReason,
  });
}

/// Event payload emitted on payment failure or retry transitions.
class HoldPaymentEvent {
  final String holdId;
  final String? reason;
  final int retryCount;
  final int maxRetries;
  final int expiresAt;
  final int remainingMs;
  final int timestamp;

  const HoldPaymentEvent({
    required this.holdId,
    this.reason,
    required this.retryCount,
    required this.maxRetries,
    required this.expiresAt,
    required this.remainingMs,
    required this.timestamp,
  });
}

/// Immutable point-in-time view of [HoldTimerController].
class HoldTimerSnapshot {
  final String holdId;
  final HoldTimerStatus status;
  final HoldUrgency urgency;
  final int createdAt;
  final int expiresAt;
  final int durationMs;
  final int remainingMs;
  final double progress;
  final String formatted;
  final int retryCount;
  final int maxRetries;
  final int? lastSyncedAt;
  final bool isRunning;
  final bool isTerminal;

  const HoldTimerSnapshot({
    required this.holdId,
    required this.status,
    required this.urgency,
    required this.createdAt,
    required this.expiresAt,
    required this.durationMs,
    required this.remainingMs,
    required this.progress,
    required this.formatted,
    required this.retryCount,
    required this.maxRetries,
    required this.lastSyncedAt,
    required this.isRunning,
    required this.isTerminal,
  });
}

typedef HoldHeartbeatFetcher = Future<HoldHeartbeatSnapshot?> Function(String holdId);
typedef HoldTimerTickCallback = void Function(HoldTimerSnapshot snapshot);
typedef HoldUrgencyCallback = void Function(HoldUrgency urgency, HoldTimerSnapshot snapshot);
typedef HoldPaymentCallback = void Function(HoldPaymentEvent event);
typedef HoldExpiredCallback = void Function(HoldTimerSnapshot snapshot);
typedef HoldHeartbeatCallback = void Function(
  HoldHeartbeatSnapshot heartbeat,
  HoldTimerSnapshot snapshot,
);
typedef HoldHeartbeatErrorCallback = void Function(Object error, int consecutiveErrors);
typedef HoldStateChangeCallback = void Function(
  HoldTimerStatus next,
  HoldTimerStatus previous,
  HoldTimerSnapshot snapshot,
);

/// Formats remaining milliseconds as `MM:SS`.
String formatHoldRemaining(int remainingMs) {
  if (remainingMs <= 0) return '00:00';
  final totalSeconds = remainingMs ~/ 1000;
  final minutes = (totalSeconds ~/ 60).toString().padLeft(2, '0');
  final seconds = (totalSeconds % 60).toString().padLeft(2, '0');
  return '$minutes:$seconds';
}

/// Computes hold urgency tier from remaining milliseconds.
HoldUrgency computeHoldUrgency(
  int remainingMs, {
  int warningThresholdMs = kDefaultWarningThresholdMs,
  int criticalThresholdMs = kDefaultCriticalThresholdMs,
}) {
  if (remainingMs <= 0) return HoldUrgency.expired;
  if (remainingMs < criticalThresholdMs) return HoldUrgency.critical;
  if (remainingMs < warningThresholdMs) return HoldUrgency.warning;
  return HoldUrgency.normal;
}

/// Framework-agnostic 600-second reservation countdown and heartbeat controller.
class HoldTimerController {
  final String holdId;
  final int Function() _clock;
  final int tickIntervalMs;
  final int heartbeatIntervalMs;
  final HoldHeartbeatFetcher? heartbeatFetcher;
  final int warningThresholdMs;
  final int criticalThresholdMs;
  final int maxRetries;

  final HoldTimerTickCallback? onTick;
  final HoldUrgencyCallback? onUrgencyChange;
  final HoldHeartbeatCallback? onHeartbeat;
  final HoldHeartbeatErrorCallback? onHeartbeatError;
  final HoldPaymentCallback? onPaymentFailed;
  final HoldExpiredCallback? onHoldExpired;
  final HoldPaymentCallback? onPaymentRetry;
  final HoldStateChangeCallback? onStateChange;

  final Set<HoldTimerTickCallback> _listeners = {};

  int _createdAt;
  int _expiresAt;
  int _durationMs;
  HoldTimerStatus _status = HoldTimerStatus.idle;
  HoldUrgency _urgency = HoldUrgency.normal;
  int _retryCount;
  int? _lastSyncedAt;
  int _consecutiveErrors = 0;

  Timer? _tickTimer;
  Timer? _heartbeatTimer;
  bool _heartbeatInFlight = false;
  bool _hasEmittedExpired = false;
  bool _disposed = false;

  HoldTimerController({
    required this.holdId,
    int? createdAt,
    int? expiresAt,
    int durationMs = kDefaultHoldDurationMs,
    this.tickIntervalMs = 250,
    this.heartbeatIntervalMs = kDefaultHeartbeatIntervalMs,
    this.heartbeatFetcher,
    this.warningThresholdMs = kDefaultWarningThresholdMs,
    this.criticalThresholdMs = kDefaultCriticalThresholdMs,
    this.maxRetries = kDefaultMaxPaymentRetries,
    int retryCount = 0,
    int Function()? clock,
    this.onTick,
    this.onUrgencyChange,
    this.onHeartbeat,
    this.onHeartbeatError,
    this.onPaymentFailed,
    this.onHoldExpired,
    this.onPaymentRetry,
    this.onStateChange,
  })  : _clock = clock ?? (() => DateTime.now().millisecondsSinceEpoch),
        _createdAt = createdAt ?? (clock ?? (() => DateTime.now().millisecondsSinceEpoch))(),
        _durationMs = durationMs > 0 ? durationMs : kDefaultHoldDurationMs,
        _expiresAt = expiresAt ??
            ((createdAt ?? (clock ?? (() => DateTime.now().millisecondsSinceEpoch))()) +
                (durationMs > 0 ? durationMs : kDefaultHoldDurationMs)),
        _retryCount = retryCount < 0 ? 0 : retryCount {
    final remaining = _remainingMs();
    if (remaining <= 0) {
      _status = HoldTimerStatus.expired;
      _urgency = HoldUrgency.expired;
      _hasEmittedExpired = true;
    } else {
      _urgency = computeHoldUrgency(
        remaining,
        warningThresholdMs: warningThresholdMs,
        criticalThresholdMs: criticalThresholdMs,
      );
    }
  }

  bool get isTerminal =>
      _status == HoldTimerStatus.expired ||
      _status == HoldTimerStatus.fulfilled ||
      _status == HoldTimerStatus.released ||
      _status == HoldTimerStatus.cancelled;

  bool get isRunning => _tickTimer != null && !_disposed && !isTerminal;

  int _remainingMs() {
    if (isTerminal) return 0;
    final diff = _expiresAt - _clock();
    return diff > 0 ? diff : 0;
  }

  HoldTimerSnapshot getSnapshot() {
    final remaining = _remainingMs();
    final total = _expiresAt - _createdAt;
    final safeTotal = total > 0 ? total : 1;
    final progress = isTerminal ? 0.0 : (remaining / safeTotal).clamp(0.0, 1.0);
    return HoldTimerSnapshot(
      holdId: holdId,
      status: _status,
      urgency: isTerminal
          ? HoldUrgency.expired
          : computeHoldUrgency(
              remaining,
              warningThresholdMs: warningThresholdMs,
              criticalThresholdMs: criticalThresholdMs,
            ),
      createdAt: _createdAt,
      expiresAt: _expiresAt,
      durationMs: _durationMs,
      remainingMs: remaining,
      progress: progress,
      formatted: formatHoldRemaining(remaining),
      retryCount: _retryCount,
      maxRetries: maxRetries,
      lastSyncedAt: _lastSyncedAt,
      isRunning: isRunning,
      isTerminal: isTerminal,
    );
  }

  void Function() subscribe(HoldTimerTickCallback listener) {
    _listeners.add(listener);
    return () => _listeners.remove(listener);
  }

  void start() {
    if (_disposed || isTerminal) return;
    if (_remainingMs() <= 0) {
      _transitionToExpired();
      return;
    }
    if (_status == HoldTimerStatus.idle) {
      _setStatus(HoldTimerStatus.active);
    }
    _tickTimer ??= Timer.periodic(Duration(milliseconds: tickIntervalMs), (_) => _handleTick());
    if (heartbeatFetcher != null && heartbeatIntervalMs > 0) {
      _heartbeatTimer ??=
          Timer.periodic(Duration(milliseconds: heartbeatIntervalMs), (_) => syncNow());
    }
    _emitSnapshot();
  }

  void pause() {
    _clearTimers();
    _emitSnapshot();
  }

  void resume() {
    if (_disposed || isTerminal) return;
    start();
  }

  void stop() {
    _clearTimers();
    if (!isTerminal && _status != HoldTimerStatus.idle) {
      _setStatus(HoldTimerStatus.cancelled);
    } else {
      _emitSnapshot();
    }
  }

  void dispose() {
    if (_disposed) return;
    _disposed = true;
    _clearTimers();
    _listeners.clear();
  }

  Future<HoldHeartbeatSnapshot?> syncNow() async {
    if (_disposed || isTerminal || heartbeatFetcher == null || _heartbeatInFlight) {
      return null;
    }
    _heartbeatInFlight = true;
    try {
      final heartbeat = await heartbeatFetcher!(holdId);
      if (_disposed) return null;
      _consecutiveErrors = 0;
      syncServerHold(heartbeat);
      return heartbeat;
    } catch (error) {
      if (_disposed) return null;
      _consecutiveErrors += 1;
      onHeartbeatError?.(error, _consecutiveErrors);
      return null;
    } finally {
      _heartbeatInFlight = false;
    }
  }

  void syncServerHold(HoldHeartbeatSnapshot? heartbeat) {
    if (_disposed || isTerminal) return;
    _lastSyncedAt = _clock();

    if (heartbeat == null) {
      _transitionToExpired();
      return;
    }

    if (heartbeat.expiresAt > 0) {
      _expiresAt = heartbeat.expiresAt;
    } else if (heartbeat.remainingTtlMs > 0) {
      _expiresAt = _lastSyncedAt! + heartbeat.remainingTtlMs;
    }

    final previousRetries = _retryCount;
    if (heartbeat.retryCount >= 0) {
      _retryCount = heartbeat.retryCount;
    }

    onHeartbeat?.(heartbeat, getSnapshot());

    if (heartbeat.state == SdkHoldState.fulfilled) {
      markFulfilled();
      return;
    }
    if (heartbeat.state == SdkHoldState.expiredRelease || heartbeat.remainingTtlMs <= 0) {
      _transitionToExpired();
      return;
    }
    if (heartbeat.paymentFailed) {
      reportPaymentFailed(heartbeat.failureReason);
      return;
    }
    if (heartbeat.state == SdkHoldState.paymentRetrying) {
      final enteredRetry =
          _status != HoldTimerStatus.paymentRetrying || _retryCount > previousRetries;
      _setStatus(HoldTimerStatus.paymentRetrying);
      if (enteredRetry) {
        onPaymentRetry?.(_buildPaymentEvent(heartbeat.failureReason));
      }
      _emitSnapshot();
      return;
    }

    if (_status != HoldTimerStatus.active && _status != HoldTimerStatus.idle) {
      _setStatus(HoldTimerStatus.active);
    }
    _checkUrgencyTransition();
    _emitSnapshot();
  }

  void reportPaymentFailed([String? reason]) {
    if (_disposed || isTerminal) return;
    _setStatus(HoldTimerStatus.paymentFailed);
    onPaymentFailed?.(_buildPaymentEvent(reason));
    _emitSnapshot();
  }

  bool retryPayment({int? extendedExpiresAt, String? reason}) {
    if (_disposed || isTerminal) return false;
    if (_retryCount >= maxRetries) {
      reportPaymentFailed(reason ?? 'Maximum payment retry attempts exceeded');
      return false;
    }
    _retryCount += 1;
    if (extendedExpiresAt != null && extendedExpiresAt > _expiresAt) {
      _expiresAt = extendedExpiresAt;
      final span = _expiresAt - _createdAt;
      if (span > _durationMs) _durationMs = span;
    }
    _setStatus(HoldTimerStatus.paymentRetrying);
    _checkUrgencyTransition();
    onPaymentRetry?.(_buildPaymentEvent(reason));
    _emitSnapshot();
    return true;
  }

  void markFulfilled() {
    if (_disposed || isTerminal) return;
    _clearTimers();
    _setStatus(HoldTimerStatus.fulfilled);
    _emitSnapshot();
  }

  void markReleased() {
    if (_disposed || isTerminal) return;
    _clearTimers();
    _setStatus(HoldTimerStatus.released);
    _emitSnapshot();
  }

  void _handleTick() {
    if (_disposed || isTerminal) return;
    if (_remainingMs() <= 0) {
      _transitionToExpired();
      return;
    }
    _checkUrgencyTransition();
    _emitSnapshot();
  }

  void _transitionToExpired() {
    _clearTimers();
    _setStatus(HoldTimerStatus.expired);
    _urgency = HoldUrgency.expired;
    final snapshot = getSnapshot();
    if (!_hasEmittedExpired) {
      _hasEmittedExpired = true;
      onHoldExpired?.(snapshot);
    }
    for (final listener in List<HoldTimerTickCallback>.from(_listeners)) {
      listener(snapshot);
    }
  }

  void _setStatus(HoldTimerStatus next) {
    final prev = _status;
    if (prev == next) return;
    _status = next;
    onStateChange?.(next, prev, getSnapshot());
  }

  void _checkUrgencyTransition() {
    final next = computeHoldUrgency(
      _remainingMs(),
      warningThresholdMs: warningThresholdMs,
      criticalThresholdMs: criticalThresholdMs,
    );
    if (next != _urgency) {
      _urgency = next;
      onUrgencyChange?.(next, getSnapshot());
    }
  }

  HoldPaymentEvent _buildPaymentEvent(String? reason) {
    return HoldPaymentEvent(
      holdId: holdId,
      reason: reason,
      retryCount: _retryCount,
      maxRetries: maxRetries,
      expiresAt: _expiresAt,
      remainingMs: _remainingMs(),
      timestamp: _clock(),
    );
  }

  void _emitSnapshot() {
    final snapshot = getSnapshot();
    onTick?.(snapshot);
    for (final listener in List<HoldTimerTickCallback>.from(_listeners)) {
      listener(snapshot);
    }
  }

  void _clearTimers() {
    _tickTimer?.cancel();
    _tickTimer = null;
    _heartbeatTimer?.cancel();
    _heartbeatTimer = null;
  }
}
