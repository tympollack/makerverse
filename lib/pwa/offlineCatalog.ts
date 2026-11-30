import {
  verifyProvenanceWatermark,
  type ProvenanceVerificationResult,
} from "@/lib/provenance/watermark";
import type { POSCatalogItem, POSCatalogResponse } from "@/lib/pwa/catalogTypes";

const DB_NAME = "makerverse-pos-offline";
const DB_VERSION = 1;
const CATALOG_STORE = "catalogs";

export interface VerifiedPOSCatalogItem extends POSCatalogItem {
  verification: ProvenanceVerificationResult;
}

export interface LoadedPOSCatalog {
  items: VerifiedPOSCatalogItem[];
  catalogVersion?: string;
  generatedAt?: string;
  offline: boolean;
  storedAt?: string;
  verifiedCount: number;
  error?: string;
}

export function openOfflineDb(): Promise<IDBDatabase> {
  if (typeof indexedDB === "undefined") {
    return Promise.reject(new Error("IndexedDB is unavailable"));
  }

  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(CATALOG_STORE)) {
        db.createObjectStore(CATALOG_STORE, { keyPath: "key" });
      }
      if (!db.objectStoreNames.contains("outbox")) {
        db.createObjectStore("outbox", { keyPath: "txId" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export function idbRequest<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export function idbTransactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value),
  );
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

export function authorizationIdentity(authorizationHeader: string): string {
  const token = authorizationHeader.replace(/^Bearer\s+/i, "");
  const [, payload] = token.split(".");
  if (payload) {
    try {
      let normalized = payload.replace(/-/g, "+").replace(/_/g, "/");
      normalized += "=".repeat((4 - (normalized.length % 4)) % 4);
      const decoded = JSON.parse(globalThis.atob(normalized)) as { sub?: unknown };
      if (typeof decoded.sub === "string" && decoded.sub) {
        return `sub:${decoded.sub}`;
      }
    } catch {
      // Opaque API keys remain scoped to the credential itself.
    }
  }
  return `token:${authorizationHeader || "anonymous"}`;
}

async function catalogCacheKey(authorizationHeader: string): Promise<string> {
  return sha256Hex(authorizationIdentity(authorizationHeader));
}

export async function writeCatalogCache(
  authorizationHeader: string,
  catalog: POSCatalogResponse,
): Promise<void> {
  const db = await openOfflineDb();
  try {
    const key = await catalogCacheKey(authorizationHeader);
    const tx = db.transaction(CATALOG_STORE, "readwrite");
    await idbRequest(tx.objectStore(CATALOG_STORE).put({
      key,
      body: JSON.stringify(catalog),
      storedAt: new Date().toISOString(),
    }));
    await idbTransactionDone(tx);
  } finally {
    db.close();
  }
}

export async function readCatalogCache(
  authorizationHeader: string,
): Promise<{ catalog: POSCatalogResponse; storedAt?: string } | null> {
  const db = await openOfflineDb();
  try {
    const key = await catalogCacheKey(authorizationHeader);
    const tx = db.transaction(CATALOG_STORE, "readonly");
    const cached = await idbRequest(tx.objectStore(CATALOG_STORE).get(key));
    if (!cached?.body) return null;
    return {
      catalog: JSON.parse(cached.body) as POSCatalogResponse,
      storedAt: cached.storedAt,
    };
  } finally {
    db.close();
  }
}

function validCatalog(value: unknown): value is POSCatalogResponse {
  return Boolean(
    value &&
      typeof value === "object" &&
      Array.isArray((value as POSCatalogResponse).items),
  );
}

async function verifyCatalogItems(items: POSCatalogItem[]): Promise<VerifiedPOSCatalogItem[]> {
  const pinnedPublicKey = process.env.NEXT_PUBLIC_MAKERVERSE_PROVENANCE_PUBLIC_KEY || undefined;
  return Promise.all(items.map(async (item) => ({
    ...item,
    verification: await verifyProvenanceWatermark(
      item.provenance.payload,
      item.provenance.watermark,
      { pinnedPublicKey },
    ),
  })));
}

async function hydrateCatalog(
  catalog: POSCatalogResponse,
  options: { offline: boolean; storedAt?: string },
): Promise<LoadedPOSCatalog> {
  const items = await verifyCatalogItems(catalog.items);
  return {
    items,
    catalogVersion: catalog.catalogVersion,
    generatedAt: catalog.generatedAt,
    offline: options.offline,
    storedAt: options.storedAt,
    verifiedCount: items.filter((item) => item.verification.valid).length,
  };
}

/**
 * Loads the POS catalog online when possible and falls back to the signed
 * IndexedDB snapshot when the network or service-worker catalog path is offline.
 */
export async function loadPOSCatalog(accessToken: string): Promise<LoadedPOSCatalog> {
  const authorizationHeader = `Bearer ${accessToken}`;

  try {
    const response = await fetch("/api/pos/catalog", {
      headers: { Authorization: authorizationHeader },
    });

    if (response.ok) {
      const body = await response.json();
      if (!validCatalog(body)) {
        throw new Error("POS catalog response was malformed");
      }
      const fromServiceWorkerCache = response.headers.get("X-Makerverse-Offline-Catalog") === "1";
      if (!fromServiceWorkerCache) {
        await writeCatalogCache(authorizationHeader, body).catch(() => {});
      }
      return hydrateCatalog(body, {
        offline: fromServiceWorkerCache,
        storedAt: response.headers.get("X-Makerverse-Catalog-Stored-At") || undefined,
      });
    }

    if (response.status === 401 || response.status === 403) {
      return {
        items: [],
        offline: false,
        verifiedCount: 0,
        error: "Not authorized to load the POS catalog",
      };
    }
  } catch {
    // Fall through to the explicit offline snapshot below.
  }

  try {
    const cached = await readCatalogCache(authorizationHeader);
    if (cached && validCatalog(cached.catalog)) {
      return hydrateCatalog(cached.catalog, {
        offline: true,
        storedAt: cached.storedAt,
      });
    }
  } catch {
    // Report the empty state below.
  }

  return {
    items: [],
    offline: typeof navigator !== "undefined" ? !navigator.onLine : false,
    verifiedCount: 0,
    error: "Offline catalog is unavailable until the booth catalog is synchronized once online",
  };
}
