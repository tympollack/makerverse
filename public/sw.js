const SW_VERSION = "makerverse-pos-v1";
const STATIC_CACHE = `${SW_VERSION}-static`;
const RUNTIME_CACHE = `${SW_VERSION}-runtime`;
const DB_NAME = "makerverse-pos-offline";
const DB_VERSION = 1;
const CATALOG_STORE = "catalogs";

const APP_SHELL_URLS = [
  "/",
  "/vendor/pos",
  "/manifest.webmanifest",
  "/icons/makerverse-192.png",
  "/icons/makerverse-512.png",
];

function openOfflineDb() {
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

function idbRequest(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function idbTransactionDone(transaction) {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}

async function sha256Hex(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

function authorizationIdentity(authorization) {
  const token = authorization.replace(/^Bearer\s+/i, "");
  const [, payload] = token.split(".");
  if (payload) {
    try {
      let normalized = payload.replace(/-/g, "+").replace(/_/g, "/");
      normalized += "=".repeat((4 - (normalized.length % 4)) % 4);
      const decoded = JSON.parse(atob(normalized));
      if (typeof decoded.sub === "string" && decoded.sub) {
        return `sub:${decoded.sub}`;
      }
    } catch {
      // Opaque API keys remain scoped to the credential itself.
    }
  }
  return `token:${authorization || "anonymous"}`;
}

async function catalogCacheKey(request) {
  const authorization = request.headers.get("authorization") || "anonymous";
  return sha256Hex(authorizationIdentity(authorization));
}

async function writeCatalogCache(key, body) {
  const db = await openOfflineDb();
  try {
    const tx = db.transaction(CATALOG_STORE, "readwrite");
    await idbRequest(tx.objectStore(CATALOG_STORE).put({
      key,
      body,
      storedAt: new Date().toISOString(),
    }));
    await idbTransactionDone(tx);
  } finally {
    db.close();
  }
}

async function readCatalogCache(key) {
  const db = await openOfflineDb();
  try {
    const tx = db.transaction(CATALOG_STORE, "readonly");
    return await idbRequest(tx.objectStore(CATALOG_STORE).get(key));
  } finally {
    db.close();
  }
}

async function cacheCatalogResponse(request, response) {
  if (!response.ok) return;
  const body = await response.clone().text();
  try {
    const parsed = JSON.parse(body);
    if (!parsed || !Array.isArray(parsed.items)) return;
    const key = await catalogCacheKey(request);
    await writeCatalogCache(key, body);
  } catch {
    // Never block a live catalog response because the offline cache write failed.
  }
}

async function networkFirstCatalog(request) {
  try {
    const response = await fetch(request);
    await cacheCatalogResponse(request, response);
    return response;
  } catch (networkError) {
    const key = await catalogCacheKey(request);
    const cached = await readCatalogCache(key);
    if (!cached || !cached.body) {
      throw networkError;
    }

    return new Response(cached.body, {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
        "X-Makerverse-Offline-Catalog": "1",
        "X-Makerverse-Catalog-Stored-At": cached.storedAt || "",
      },
    });
  }
}

async function cacheFirstStatic(request) {
  const cached = await caches.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) {
    const cache = await caches.open(STATIC_CACHE);
    await cache.put(request, response.clone());
  }
  return response;
}

async function networkFirstNavigation(request) {
  try {
    const response = await fetch(request);
    if (response.ok) {
      const cache = await caches.open(RUNTIME_CACHE);
      await cache.put(request, response.clone());
    }
    return response;
  } catch (networkError) {
    const cachedPage = await caches.match(request);
    if (cachedPage) return cachedPage;

    const fallback = await caches.match("/vendor/pos") || await caches.match("/");
    if (fallback) return fallback;
    throw networkError;
  }
}

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(STATIC_CACHE);
    await Promise.allSettled(APP_SHELL_URLS.map((url) => cache.add(url)));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const cacheNames = await caches.keys();
    await Promise.all(
      cacheNames
        .filter((name) => name.startsWith("makerverse-pos-") && name !== STATIC_CACHE && name !== RUNTIME_CACHE)
        .map((name) => caches.delete(name)),
    );
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (url.pathname === "/api/pos/catalog") {
    event.respondWith(networkFirstCatalog(request));
    return;
  }

  if (request.mode === "navigate") {
    event.respondWith(networkFirstNavigation(request));
    return;
  }

  if (
    url.pathname.startsWith("/_next/static/") ||
    url.pathname.startsWith("/icons/") ||
    url.pathname === "/manifest.webmanifest" ||
    url.pathname === "/manifest.json"
  ) {
    event.respondWith(cacheFirstStatic(request));
  }
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    event.waitUntil(self.skipWaiting());
  }
});
