// lib/version/dart/offline_queue.dart
part of makerverse_sdk;

/// Supported offline demand action types queued for flaky mobile connections.
enum DemandActionType { signalInterest, unsignalInterest, notifyDrop, nfcDemandTap }

/// Delivery status for a queued demand item.
enum DemandQueueItemStatus { pending, inFlight, failedPermanent }

/// Overflow strategy when the offline queue reaches [OfflineDemandQueue.maxQueueSize].
enum QueueOverflowPolicy { dropOldest, reject }

/// Serializable demand record compatible with SQLite TEXT columns and Hive boxes.
class QueuedDemandItem {
  final String id;
  final DemandActionType type;
  final String productId;
  final String? batchId;
  final bool? active;
  final int? signalStrength;
  final String? email;
  final Map<String, Object?>? metadata;
  final int createdAt;
  final int updatedAt;
  final int attempts;
  final int nextRetryAt;
  final String? lastError;
  final DemandQueueItemStatus status;

  const QueuedDemandItem({
    required this.id,
    required this.type,
    required this.productId,
    this.batchId,
    this.active,
    this.signalStrength,
    this.email,
    this.metadata,
    required this.createdAt,
    required this.updatedAt,
    this.attempts = 0,
    required this.nextRetryAt,
    this.lastError,
    this.status = DemandQueueItemStatus.pending,
  });

  QueuedDemandItem copyWith({
    DemandActionType? type,
    bool? active,
    int? signalStrength,
    Map<String, Object?>? metadata,
    int? updatedAt,
    int? attempts,
    int? nextRetryAt,
    String? lastError,
    DemandQueueItemStatus? status,
  }) {
    return QueuedDemandItem(
      id: id,
      type: type ?? this.type,
      productId: productId,
      batchId: batchId,
      active: active ?? this.active,
      signalStrength: signalStrength ?? this.signalStrength,
      email: email,
      metadata: metadata ?? this.metadata,
      createdAt: createdAt,
      updatedAt: updatedAt ?? this.updatedAt,
      attempts: attempts ?? this.attempts,
      nextRetryAt: nextRetryAt ?? this.nextRetryAt,
      lastError: lastError ?? this.lastError,
      status: status ?? this.status,
    );
  }

  Map<String, Object?> toJson() => {
        'id': id,
        'type': type.name,
        'productId': productId,
        if (batchId != null) 'batchId': batchId,
        if (active != null) 'active': active,
        if (signalStrength != null) 'signalStrength': signalStrength,
        if (email != null) 'email': email,
        if (metadata != null) 'metadata': metadata,
        'createdAt': createdAt,
        'updatedAt': updatedAt,
        'attempts': attempts,
        'nextRetryAt': nextRetryAt,
        if (lastError != null) 'lastError': lastError,
        'status': status.name,
      };

  factory QueuedDemandItem.fromJson(Map<String, Object?> json) {
    final typeName = json['type'] as String? ?? 'signalInterest';
    final statusName = json['status'] as String? ?? 'pending';
    return QueuedDemandItem(
      id: json['id'] as String,
      type: DemandActionType.values.firstWhere(
        (v) => v.name == typeName,
        orElse: () => DemandActionType.signalInterest,
      ),
      productId: json['productId'] as String,
      batchId: json['batchId'] as String?,
      active: json['active'] as bool?,
      signalStrength: json['signalStrength'] as int?,
      email: json['email'] as String?,
      metadata: (json['metadata'] as Map?)?.cast<String, Object?>(),
      createdAt: json['createdAt'] as int,
      updatedAt: json['updatedAt'] as int,
      attempts: json['attempts'] as int? ?? 0,
      nextRetryAt: json['nextRetryAt'] as int,
      lastError: json['lastError'] as String?,
      status: DemandQueueItemStatus.values.firstWhere(
        (v) => v.name == statusName,
        orElse: () => DemandQueueItemStatus.pending,
      ),
    );
  }
}

/// Outcome returned by a caller-supplied transport sender.
class DemandSendResult {
  final bool ok;
  final int? status;
  final bool retryable;
  final bool authRequired;
  final String? error;

  const DemandSendResult({
    required this.ok,
    this.status,
    this.retryable = true,
    this.authRequired = false,
    this.error,
  });
}

/// Summary returned after a flush pass.
class DemandQueueFlushResult {
  final int synced;
  final int retried;
  final int failedPermanent;
  final int skipped;
  final int remaining;
  final String? pausedReason;

  const DemandQueueFlushResult({
    required this.synced,
    required this.retried,
    required this.failedPermanent,
    required this.skipped,
    required this.remaining,
    this.pausedReason,
  });
}

/// Storage backend interface (implement with `sqflite`, `hive`, or memory).
abstract class DemandQueueStorageAdapter {
  Future<List<QueuedDemandItem>> loadAll();
  Future<void> upsert(QueuedDemandItem item);
  Future<void> remove(String id);
  Future<void> clear();
}

/// Minimal Hive box adapter interface so `makerverse_sdk` stays zero-dependency.
abstract class KeyValueBoxLike {
  Future<void> put(String key, String value);
  Future<void> delete(String key);
  Future<Iterable<String>> values();
  Future<void> clear();
}

/// Minimal parameterized SQLite driver interface.
abstract class SqliteDriverLike {
  Future<void> execute(String sql, [List<Object?> params]);
  Future<List<Map<String, Object?>>> query(String sql, [List<Object?> params]);
}

/// In-memory queue storage for tests and ephemeral sessions.
class InMemoryDemandQueueStorage implements DemandQueueStorageAdapter {
  final Map<String, QueuedDemandItem> _items = {};

  @override
  Future<List<QueuedDemandItem>> loadAll() async {
    final list = _items.values.toList()..sort((a, b) => a.createdAt.compareTo(b.createdAt));
    return list;
  }

  @override
  Future<void> upsert(QueuedDemandItem item) async {
    _items[item.id] = item;
  }

  @override
  Future<void> remove(String id) async {
    _items.remove(id);
  }

  @override
  Future<void> clear() async {
    _items.clear();
  }
}

/// Hive/key-value box storage adapter.
class HiveBoxDemandQueueStorage implements DemandQueueStorageAdapter {
  final KeyValueBoxLike box;

  HiveBoxDemandQueueStorage(this.box);

  @override
  Future<List<QueuedDemandItem>> loadAll() async {
    final rawValues = await box.values();
    final items = <QueuedDemandItem>[];
    for (final raw in rawValues) {
      try {
        final decoded = jsonDecode(raw) as Map<String, Object?>;
        items.add(QueuedDemandItem.fromJson(decoded));
      } catch (_) {
        // Ignore corrupt entries
      }
    }
    items.sort((a, b) => a.createdAt.compareTo(b.createdAt));
    return items;
  }

  @override
  Future<void> upsert(QueuedDemandItem item) => box.put(item.id, jsonEncode(item.toJson()));

  @override
  Future<void> remove(String id) => box.delete(id);

  @override
  Future<void> clear() => box.clear();
}

/// SQLite-backed storage adapter using parameterized statements exclusively.
class SqliteDemandQueueStorage implements DemandQueueStorageAdapter {
  final SqliteDriverLike driver;
  final String tableName;
  bool _initialized = false;

  SqliteDemandQueueStorage(this.driver, {this.tableName = 'makerverse_demand_queue'}) {
    if (!RegExp(r'^[a-zA-Z_][a-zA-Z0-9_]*$').hasMatch(tableName)) {
      throw ArgumentError('Invalid SQLite table name: "$tableName"');
    }
  }

  Future<void> _ensureTable() async {
    if (_initialized) return;
    await driver.execute(
      'CREATE TABLE IF NOT EXISTS $tableName (id TEXT PRIMARY KEY, payload TEXT NOT NULL, created_at INTEGER NOT NULL, next_retry_at INTEGER NOT NULL, status TEXT NOT NULL)',
    );
    _initialized = true;
  }

  @override
  Future<List<QueuedDemandItem>> loadAll() async {
    await _ensureTable();
    final rows = await driver.query('SELECT payload FROM $tableName ORDER BY created_at ASC');
    final items = <QueuedDemandItem>[];
    for (final row in rows) {
      final raw = row['payload'];
      if (raw is! String) continue;
      try {
        items.add(QueuedDemandItem.fromJson(jsonDecode(raw) as Map<String, Object?>));
      } catch (_) {
        // Ignore corrupt entries
      }
    }
    return items;
  }

  @override
  Future<void> upsert(QueuedDemandItem item) async {
    await _ensureTable();
    await driver.execute(
      'INSERT OR REPLACE INTO $tableName (id, payload, created_at, next_retry_at, status) VALUES (?, ?, ?, ?, ?)',
      [item.id, jsonEncode(item.toJson()), item.createdAt, item.nextRetryAt, item.status.name],
    );
  }

  @override
  Future<void> remove(String id) async {
    await _ensureTable();
    await driver.execute('DELETE FROM $tableName WHERE id = ?', [id]);
  }

  @override
  Future<void> clear() async {
    await _ensureTable();
    await driver.execute('DELETE FROM $tableName');
  }
}

typedef DemandItemSender = Future<DemandSendResult> Function(QueuedDemandItem item);

/// Computes capped exponential backoff in milliseconds.
int computeDemandBackoffMs(
  int attempts, {
  int baseBackoffMs = 1000,
  int maxBackoffMs = 60000,
}) {
  final safeAttempts = attempts < 1 ? 1 : attempts;
  final raw = (baseBackoffMs * pow(2, safeAttempts - 1)).round();
  return raw > maxBackoffMs ? maxBackoffMs : raw;
}

/// Offline demand queue with signal coalescing, backoff, and single-flight flushing.
class OfflineDemandQueue {
  final DemandQueueStorageAdapter storage;
  final DemandItemSender? sender;
  final int maxQueueSize;
  final QueueOverflowPolicy overflowPolicy;
  final int maxAttempts;
  final int baseBackoffMs;
  final int maxBackoffMs;
  final int Function() _clock;
  final bool Function() _isOnline;

  Future<DemandQueueFlushResult>? _activeFlush;
  Timer? _autoFlushTimer;
  int _idCounter = 0;

  OfflineDemandQueue({
    DemandQueueStorageAdapter? storage,
    this.sender,
    this.maxQueueSize = 200,
    this.overflowPolicy = QueueOverflowPolicy.dropOldest,
    this.maxAttempts = 5,
    this.baseBackoffMs = 1000,
    this.maxBackoffMs = 60000,
    int Function()? clock,
    bool Function()? isOnline,
  })  : storage = storage ?? InMemoryDemandQueueStorage(),
        _clock = clock ?? (() => DateTime.now().millisecondsSinceEpoch),
        _isOnline = isOnline ?? (() => true);

  String _nextId() {
    _idCounter += 1;
    return 'dq_${_clock()}_$_idCounter';
  }

  Future<QueuedDemandItem> enqueue({
    String? id,
    required DemandActionType type,
    required String productId,
    String? batchId,
    bool? active,
    int? signalStrength,
    String? email,
    Map<String, Object?>? metadata,
  }) async {
    final now = _clock();
    final existing = await storage.loadAll();

    if (type == DemandActionType.signalInterest || type == DemandActionType.unsignalInterest) {
      for (final item in existing) {
        if (item.status == DemandQueueItemStatus.pending &&
            item.productId == productId &&
            (item.type == DemandActionType.signalInterest ||
                item.type == DemandActionType.unsignalInterest)) {
          final updated = item.copyWith(
            type: type,
            active: type == DemandActionType.signalInterest ? (active ?? true) : false,
            signalStrength: signalStrength,
            metadata: metadata,
            updatedAt: now,
            nextRetryAt: now,
          );
          await storage.upsert(updated);
          return updated;
        }
      }
    }

    if (type == DemandActionType.notifyDrop && batchId != null) {
      for (final item in existing) {
        if (item.status == DemandQueueItemStatus.pending &&
            item.type == DemandActionType.notifyDrop &&
            item.batchId == batchId) {
          return item;
        }
      }
    }

    if (existing.length >= maxQueueSize) {
      if (overflowPolicy == QueueOverflowPolicy.reject) {
        throw StateError('Offline demand queue limit ($maxQueueSize) reached');
      }
      final sorted = List<QueuedDemandItem>.from(existing)
        ..sort((a, b) => a.createdAt.compareTo(b.createdAt));
      final evictCount = existing.length - maxQueueSize + 1;
      for (var i = 0; i < evictCount; i++) {
        await storage.remove(sorted[i].id);
      }
    }

    final record = QueuedDemandItem(
      id: id ?? _nextId(),
      type: type,
      productId: productId.trim(),
      batchId: batchId,
      active: type == DemandActionType.unsignalInterest ? false : active,
      signalStrength: signalStrength,
      email: email,
      metadata: metadata,
      createdAt: now,
      updatedAt: now,
      nextRetryAt: now,
    );
    await storage.upsert(record);
    return record;
  }

  Future<DemandQueueFlushResult> flush({bool force = false, DemandItemSender? overrideSender}) {
    if (_activeFlush != null) return _activeFlush!;
    final future = _runFlush(force: force, overrideSender: overrideSender);
    _activeFlush = future.whenComplete(() => _activeFlush = null);
    return _activeFlush!;
  }

  void startAutoFlush({Duration interval = const Duration(seconds: 10)}) {
    stopAutoFlush();
    _autoFlushTimer = Timer.periodic(interval, (_) => flush());
  }

  void stopAutoFlush() {
    _autoFlushTimer?.cancel();
    _autoFlushTimer = null;
  }

  Future<DemandQueueFlushResult> _runFlush({
    required bool force,
    DemandItemSender? overrideSender,
  }) async {
    final activeSender = overrideSender ?? sender;
    final items = await storage.loadAll();

    if (!_isOnline() && !force) {
      return DemandQueueFlushResult(
        synced: 0,
        retried: 0,
        failedPermanent: 0,
        skipped: items.where((i) => i.status == DemandQueueItemStatus.pending).length,
        remaining: items.length,
        pausedReason: 'offline',
      );
    }

    if (activeSender == null) {
      throw StateError('OfflineDemandQueue.flush requires a sender');
    }

    final now = _clock();
    var synced = 0;
    var retried = 0;
    var failedPermanent = 0;
    var skipped = 0;
    String? pausedReason;

    for (final item in items) {
      if (item.status != DemandQueueItemStatus.pending || (!force && item.nextRetryAt > now)) {
        skipped += 1;
        continue;
      }

      await storage.upsert(item.copyWith(status: DemandQueueItemStatus.inFlight, updatedAt: _clock()));
      DemandSendResult result;
      try {
        result = await activeSender(item);
      } catch (err) {
        result = DemandSendResult(ok: false, retryable: true, error: err.toString());
      }

      if (result.ok) {
        await storage.remove(item.id);
        synced += 1;
        continue;
      }

      if (result.authRequired) {
        await storage.upsert(
          item.copyWith(
            status: DemandQueueItemStatus.pending,
            lastError: result.error ?? 'Authentication required',
            updatedAt: _clock(),
          ),
        );
        pausedReason = 'auth_required';
        break;
      }

      final nextAttempts = item.attempts + 1;
      if (!result.retryable || nextAttempts >= maxAttempts) {
        await storage.upsert(
          item.copyWith(
            status: DemandQueueItemStatus.failedPermanent,
            attempts: nextAttempts,
            lastError: result.error ?? 'Permanent failure',
            updatedAt: _clock(),
          ),
        );
        failedPermanent += 1;
      } else {
        final backoff = computeDemandBackoffMs(
          nextAttempts,
          baseBackoffMs: baseBackoffMs,
          maxBackoffMs: maxBackoffMs,
        );
        await storage.upsert(
          item.copyWith(
            status: DemandQueueItemStatus.pending,
            attempts: nextAttempts,
            nextRetryAt: _clock() + backoff,
            lastError: result.error ?? 'Retryable failure',
            updatedAt: _clock(),
          ),
        );
        retried += 1;
      }
    }

    final remaining = (await storage.loadAll()).length;
    return DemandQueueFlushResult(
      synced: synced,
      retried: retried,
      failedPermanent: failedPermanent,
      skipped: skipped,
      remaining: remaining,
      pausedReason: pausedReason,
    );
  }
}
