"use client";

import { useCallback, useEffect, useState, type Dispatch, type SetStateAction } from "react";
import type { POSTransaction } from "@/lib/mock/adminData";
import { flushPOSOutbox, listPOSOutbox, queuePOSTransaction, removePOSOutboxTransaction } from "@/lib/pwa/posOutbox";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";

export function usePOSTransactionPersistence(
  setTransactions: Dispatch<SetStateAction<POSTransaction[]>>,
) {
  const [outboxPendingCount, setOutboxPendingCount] = useState(0);

  const getAccessToken = useCallback(async (): Promise<string | null> => {
    const sb = getSupabaseBrowserClient();
    if (!sb) return null;
    try {
      const { data } = await sb.auth.getSession();
      return data?.session?.access_token ?? null;
    } catch {
      return null;
    }
  }, []);

  const updatePendingCount = useCallback(async (token: string) => {
    const queued = await listPOSOutbox(token).catch(() => []);
    setOutboxPendingCount(queued.length);
  }, []);

  const flushQueuedTransactions = useCallback(async () => {
    const token = await getAccessToken();
    if (!token) return;
    try {
      const result = await flushPOSOutbox(token);
      setOutboxPendingCount(result.remaining);
    } catch {
      // IndexedDB can be unavailable in private browsing or test environments.
    }
  }, [getAccessToken]);

  useEffect(() => {
    let active = true;
    async function loadOutboxCount() {
      const token = await getAccessToken();
      if (!token || !active) return;
      try {
        const queued = await listPOSOutbox(token);
        if (active) setOutboxPendingCount(queued.length);
      } catch {
        // IndexedDB can be unavailable in private browsing or test environments.
      }
    }

    void loadOutboxCount();
    const handleOnline = () => void flushQueuedTransactions();
    window.addEventListener("online", handleOnline);
    return () => {
      active = false;
      window.removeEventListener("online", handleOnline);
    };
  }, [flushQueuedTransactions, getAccessToken]);

  const handleTransactionComplete = useCallback((newTx: POSTransaction) => {
    setTransactions((prev) => [newTx, ...prev]);
    if (typeof fetch !== "function") return;

    void (async () => {
      const token = await getAccessToken();
      if (!token) return;

      try {
        const response = await fetch("/api/admin/pos", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify(newTx),
        });

        if (response.ok) {
          await removePOSOutboxTransaction(token, newTx.txId).catch(() => {});
          await updatePendingCount(token);
          return;
        }

        if (response.status >= 500) {
          await queuePOSTransaction(token, newTx, `HTTP ${response.status}`).catch(() => {});
          await updatePendingCount(token);
        }
      } catch (error) {
        await queuePOSTransaction(
          token,
          newTx,
          error instanceof Error ? error.message : "Network unavailable",
        ).catch(() => {});
        await updatePendingCount(token);
      }
    })();
  }, [getAccessToken, setTransactions, updatePendingCount]);

  return { handleTransactionComplete, outboxPendingCount };
}
