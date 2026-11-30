import type { POSTransaction } from "@/lib/mock/adminData";
import {
  authorizationIdentity,
  idbRequest,
  idbTransactionDone,
  openOfflineDb,
  sha256Hex,
} from "@/lib/pwa/offlineCatalog";

const OUTBOX_STORE = "outbox";

export interface POSOutboxRecord {
  txId: string;
  authorizationKey: string;
  transaction: POSTransaction;
  queuedAt: string;
  attempts: number;
  lastError?: string;
}

export interface POSOutboxFlushResult {
  synced: number;
  remaining: number;
  failed: POSOutboxRecord[];
}

async function authorizationKey(accessToken: string): Promise<string> {
  return sha256Hex(authorizationIdentity(`Bearer ${accessToken}`));
}

export async function queuePOSTransaction(
  accessToken: string,
  transaction: POSTransaction,
  lastError?: string,
): Promise<void> {
  const db = await openOfflineDb();
  try {
    const key = await authorizationKey(accessToken);
    const tx = db.transaction(OUTBOX_STORE, "readwrite");
    const existing = await idbRequest(tx.objectStore(OUTBOX_STORE).get(transaction.txId));
    await idbRequest(tx.objectStore(OUTBOX_STORE).put({
      txId: transaction.txId,
      authorizationKey: key,
      transaction,
      queuedAt: existing?.queuedAt || new Date().toISOString(),
      attempts: existing?.attempts || 0,
      lastError,
    } satisfies POSOutboxRecord));
    await idbTransactionDone(tx);
  } finally {
    db.close();
  }
}

export async function listPOSOutbox(accessToken: string): Promise<POSOutboxRecord[]> {
  const db = await openOfflineDb();
  try {
    const key = await authorizationKey(accessToken);
    const tx = db.transaction(OUTBOX_STORE, "readonly");
    const rows = await idbRequest(tx.objectStore(OUTBOX_STORE).getAll());
    return (rows as POSOutboxRecord[]).filter((row) => row.authorizationKey === key);
  } finally {
    db.close();
  }
}

export async function removePOSOutboxTransaction(
  accessToken: string,
  txId: string,
): Promise<void> {
  const db = await openOfflineDb();
  try {
    const key = await authorizationKey(accessToken);
    const tx = db.transaction(OUTBOX_STORE, "readwrite");
    const existing = await idbRequest(tx.objectStore(OUTBOX_STORE).get(txId));
    if (existing?.authorizationKey === key) {
      await idbRequest(tx.objectStore(OUTBOX_STORE).delete(txId));
    }
    await idbTransactionDone(tx);
  } finally {
    db.close();
  }
}

async function markPOSOutboxAttempt(
  record: POSOutboxRecord,
  error: string,
): Promise<void> {
  const db = await openOfflineDb();
  try {
    const tx = db.transaction(OUTBOX_STORE, "readwrite");
    await idbRequest(tx.objectStore(OUTBOX_STORE).put({
      ...record,
      attempts: record.attempts + 1,
      lastError: error,
    }));
    await idbTransactionDone(tx);
  } finally {
    db.close();
  }
}

/**
 * Replays queued booth sales in FIFO order when connectivity returns.
 * Server-side transaction IDs are stable UUIDs so replay remains idempotent.
 */
export async function flushPOSOutbox(accessToken: string): Promise<POSOutboxFlushResult> {
  const queued = (await listPOSOutbox(accessToken)).sort((a, b) =>
    a.queuedAt.localeCompare(b.queuedAt),
  );
  const failed: POSOutboxRecord[] = [];
  let synced = 0;

  for (const record of queued) {
    try {
      const response = await fetch("/api/admin/pos", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify(record.transaction),
      });

      if (response.ok) {
        await removePOSOutboxTransaction(accessToken, record.txId);
        synced += 1;
        continue;
      }

      const error = `HTTP ${response.status}`;
      await markPOSOutboxAttempt(record, error);
      failed.push({ ...record, attempts: record.attempts + 1, lastError: error });
      if (response.status === 401 || response.status === 403) {
        break;
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "Network unavailable";
      await markPOSOutboxAttempt(record, message);
      failed.push({ ...record, attempts: record.attempts + 1, lastError: message });
      break;
    }
  }

  const remainingRows = await listPOSOutbox(accessToken).catch(() => []);
  return {
    synced,
    remaining: remainingRows.length,
    failed,
  };
}
