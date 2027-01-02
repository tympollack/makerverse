// lib/sdk/spatialDeepLinks.ts
/**
 * Makerverse Headless Spatial Tag Coordinate Helpers & Universal Deep-Link Generators
 *
 * Shared coordinate conversion utilities (aligning with `ShoppablePin` 0..100% space
 * and `CozyProductTaggedPayloadSchema`) plus Universal Link and custom URI scheme
 * builders/parsers for Makerverse, Cozy, and Critterverse clients.
 */

export type DeepLinkApp = "makerverse" | "cozy" | "critterverse";

export type DeepLinkTargetType =
  | "brand"
  | "product"
  | "drop"
  | "spatial_pin"
  | "nfc_tap"
  | "hold";

/** Percentage coordinate in [0, 100] space (matches `shoppable_pins` and `cozy.product_tagged`). */
export interface SpatialPoint {
  x: number;
  y: number;
}

/** Unit-interval coordinate in [0, 1] space. */
export interface NormalizedPoint {
  x: number;
  y: number;
}

/** Viewport pixel coordinate. */
export interface PixelPoint {
  x: number;
  y: number;
}

export interface ViewportSize {
  width: number;
  height: number;
}

export interface SpatialRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SpatialPinTag extends SpatialPoint {
  id?: string;
  productId: string;
  postId?: string;
  label?: string;
  brandHandle?: string;
  batchId?: string;
  chipTier?: string;
}

export interface DeepLinkTarget {
  type: DeepLinkTargetType;
  brandHandle?: string;
  productId?: string;
  batchId?: string;
  postId?: string;
  pinId?: string;
  holdId?: string;
  /** Public NFC tag/UID identifier only (never a secret key). */
  chipUid?: string;
  coordinates?: SpatialPoint;
  sourceApp?: DeepLinkApp;
  params?: Record<string, string>;
}

export interface DeepLinkOptions {
  app?: DeepLinkApp;
  originOverride?: string;
  schemeOverride?: string;
  fallbackOrigin?: string;
}

export interface DeepLinkPair {
  app: DeepLinkApp;
  universalUrl: string;
  schemeUrl: string;
  webPath: string;
  fallbackUrl: string;
}

export interface ParsedDeepLink {
  raw: string;
  protocol: string;
  isUniversal: boolean;
  app: DeepLinkApp;
  type: DeepLinkTargetType;
  brandHandle?: string;
  productId?: string;
  batchId?: string;
  postId?: string;
  pinId?: string;
  holdId?: string;
  chipUid?: string;
  coordinates?: SpatialPoint;
  sourceApp?: DeepLinkApp;
  query: Record<string, string>;
}

export const DEFAULT_UNIVERSAL_LINK_ORIGINS: Record<DeepLinkApp, string> = {
  makerverse: "https://makerverse.sunshade.icu",
  cozy: "https://cozy.sunshade.icu",
  critterverse: "https://critterverse.sunshade.icu",
};

export const DEFAULT_CUSTOM_SCHEMES: Record<DeepLinkApp, string> = {
  makerverse: "makerverse",
  cozy: "cozy",
  critterverse: "critterverse",
};

export const DEFAULT_ALLOWED_DEEP_LINK_HOSTS: readonly string[] = [
  "makerverse.sunshade.icu",
  "makerverse-stag.sunshade.icu",
  "cozy.sunshade.icu",
  "cozy-stag.sunshade.icu",
  "critterverse.sunshade.icu",
  "critterverse-stag.sunshade.icu",
];

// ─── Spatial Coordinate Helpers ───────────────────────────────────────────────

export function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value < 0) return 0;
  if (value > 100) return 100;
  return value;
}

export function isValidSpatialCoordinate(point: SpatialPoint): boolean {
  return (
    Number.isFinite(point.x) &&
    Number.isFinite(point.y) &&
    point.x >= 0 &&
    point.x <= 100 &&
    point.y >= 0 &&
    point.y <= 100
  );
}

export function normalizeSpatialPoint(point: SpatialPoint): NormalizedPoint {
  return {
    x: clampPercent(point.x) / 100,
    y: clampPercent(point.y) / 100,
  };
}

export function denormalizeSpatialPoint(point: NormalizedPoint): SpatialPoint {
  return {
    x: clampPercent(point.x * 100),
    y: clampPercent(point.y * 100),
  };
}

export function pixelToPercent(
  pixel: PixelPoint,
  viewport: ViewportSize,
  options: { clamp?: boolean } = {},
): SpatialPoint {
  if (viewport.width <= 0 || viewport.height <= 0) {
    throw new Error("Viewport width and height must be positive numbers");
  }
  const rawX = (pixel.x / viewport.width) * 100;
  const rawY = (pixel.y / viewport.height) * 100;
  if (options.clamp === false) {
    return { x: rawX, y: rawY };
  }
  return { x: clampPercent(rawX), y: clampPercent(rawY) };
}

export function percentToPixel(point: SpatialPoint, viewport: ViewportSize): PixelPoint {
  if (viewport.width <= 0 || viewport.height <= 0) {
    throw new Error("Viewport width and height must be positive numbers");
  }
  const clamped = { x: clampPercent(point.x), y: clampPercent(point.y) };
  return {
    x: (clamped.x / 100) * viewport.width,
    y: (clamped.y / 100) * viewport.height,
  };
}

/**
 * Computes rendered image bounds inside a container for `contain` or `cover` fit modes.
 */
export function computeFittedBounds(
  natural: ViewportSize,
  container: ViewportSize,
  fit: "contain" | "cover" = "cover",
): SpatialRect {
  if (natural.width <= 0 || natural.height <= 0 || container.width <= 0 || container.height <= 0) {
    throw new Error("Natural and container dimensions must be positive numbers");
  }
  const scaleX = container.width / natural.width;
  const scaleY = container.height / natural.height;
  const scale = fit === "contain" ? Math.min(scaleX, scaleY) : Math.max(scaleX, scaleY);
  const width = natural.width * scale;
  const height = natural.height * scale;
  return {
    x: (container.width - width) / 2,
    y: (container.height - height) / 2,
    width,
    height,
  };
}

/**
 * Converts a natural-image percentage pin coordinate to container percentage space
 * accounting for `contain` letterboxing or `cover` cropping.
 */
export function imagePercentToContainerPercent(
  imagePoint: SpatialPoint,
  natural: ViewportSize,
  container: ViewportSize,
  fit: "contain" | "cover" = "cover",
): SpatialPoint {
  const bounds = computeFittedBounds(natural, container, fit);
  const pxX = bounds.x + (clampPercent(imagePoint.x) / 100) * bounds.width;
  const pxY = bounds.y + (clampPercent(imagePoint.y) / 100) * bounds.height;
  return pixelToPercent({ x: pxX, y: pxY }, container, { clamp: true });
}

export function spatialDistance(a: SpatialPoint, b: SpatialPoint): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.sqrt(dx * dx + dy * dy);
}

export function findNearestPin<T extends SpatialPoint>(
  target: SpatialPoint,
  pins: readonly T[],
  maxDistance?: number,
): { pin: T; distance: number; index: number } | null {
  let best: { pin: T; distance: number; index: number } | null = null;
  for (let i = 0; i < pins.length; i += 1) {
    const distance = spatialDistance(target, pins[i]);
    if (maxDistance !== undefined && distance > maxDistance) continue;
    if (!best || distance < best.distance) {
      best = { pin: pins[i], distance, index: i };
    }
  }
  return best;
}

export function clampPinBounds(point: SpatialPoint, marginPercent = 4): SpatialPoint {
  const safeMargin = Math.max(0, Math.min(49, marginPercent));
  const min = safeMargin;
  const max = 100 - safeMargin;
  return {
    x: Math.min(max, Math.max(min, Number.isFinite(point.x) ? point.x : min)),
    y: Math.min(max, Math.max(min, Number.isFinite(point.y) ? point.y : min)),
  };
}

/**
 * Formats coordinates for `cozy.product_tagged` stream events (`coordinate_x`, `coordinate_y`).
 */
export function toCozyTagEventCoords(point: SpatialPoint): {
  coordinate_x: number;
  coordinate_y: number;
} {
  return {
    coordinate_x: Number(clampPercent(point.x).toFixed(4)),
    coordinate_y: Number(clampPercent(point.y).toFixed(4)),
  };
}

export function fromShoppablePin(
  pin: { id: string; productId: string; x: number; y: number; label?: string },
  postId?: string,
): SpatialPinTag {
  return {
    id: pin.id,
    productId: pin.productId,
    postId,
    x: clampPercent(pin.x),
    y: clampPercent(pin.y),
    label: pin.label,
  };
}

// ─── Deep-Link Builders & Parsers ─────────────────────────────────────────────

const FORBIDDEN_PARAM_KEYS = new Set(["secret", "cmac_secret_key", "private_key", "token"]);

function sanitizeSegment(value: string): string {
  const cleaned = value.trim().replace(/^@/, "");
  if (!cleaned || cleaned.includes("..") || /[\\/\r\n\0]/.test(cleaned)) {
    throw new Error(`Invalid path segment: "${value}"`);
  }
  return encodeURIComponent(cleaned);
}

function appendTargetQuery(params: URLSearchParams, target: DeepLinkTarget): void {
  if (target.productId) params.set("product", target.productId.trim());
  if (target.batchId) params.set("batch", target.batchId.trim());
  if (target.postId) params.set("post", target.postId.trim());
  if (target.pinId) params.set("pin", target.pinId.trim());
  if (target.holdId) params.set("hold", target.holdId.trim());
  if (target.chipUid) params.set("uid", target.chipUid.trim());
  if (target.coordinates && isValidSpatialCoordinate(target.coordinates)) {
    params.set("x", String(Number(target.coordinates.x.toFixed(2))));
    params.set("y", String(Number(target.coordinates.y.toFixed(2))));
  }
  if (target.sourceApp) params.set("src", target.sourceApp);
  if (target.params) {
    for (const [key, value] of Object.entries(target.params)) {
      if (FORBIDDEN_PARAM_KEYS.has(key.toLowerCase())) continue;
      params.set(key, value);
    }
  }
}

function buildWebPath(target: DeepLinkTarget): string {
  const handle = target.brandHandle ? sanitizeSegment(target.brandHandle) : "";
  const query = new URLSearchParams();
  appendTargetQuery(query, target);
  const qs = query.toString();
  const suffix = qs ? `?${qs}` : "";

  switch (target.type) {
    case "brand":
      return `/${handle}${suffix}`;
    case "drop":
      return `/${handle || "drops"}${suffix}`;
    case "spatial_pin":
      return handle ? `/${handle}${suffix}` : `/spatial${suffix}`;
    case "nfc_tap":
      return handle ? `/${handle}${suffix}` : `/verify${suffix}`;
    case "hold":
      return handle ? `/${handle}${suffix}` : `/holds${suffix}`;
    case "product":
    default:
      return handle ? `/${handle}${suffix}` : `/products${suffix}`;
  }
}

export function buildUniversalLink(target: DeepLinkTarget, options: DeepLinkOptions = {}): string {
  const app = options.app ?? "makerverse";
  const origin = (options.originOverride ?? DEFAULT_UNIVERSAL_LINK_ORIGINS[app]).replace(/\/+$/, "");
  return `${origin}${buildWebPath(target)}`;
}

export function buildCustomSchemeLink(
  target: DeepLinkTarget,
  options: DeepLinkOptions = {},
): string {
  const app = options.app ?? "makerverse";
  const scheme = (options.schemeOverride ?? DEFAULT_CUSTOM_SCHEMES[app]).replace(/:\/+$/, "");
  const query = new URLSearchParams();
  appendTargetQuery(query, target);
  if (target.brandHandle) {
    query.set("brand", target.brandHandle.trim().replace(/^@/, ""));
  }
  const qs = query.toString();
  return `${scheme}://${target.type}${qs ? `?${qs}` : ""}`;
}

export function buildDeepLinkPair(
  target: DeepLinkTarget,
  options: DeepLinkOptions = {},
): DeepLinkPair {
  const app = options.app ?? "makerverse";
  const webPath = buildWebPath(target);
  const fallbackOrigin = (options.fallbackOrigin ?? DEFAULT_UNIVERSAL_LINK_ORIGINS.makerverse).replace(
    /\/+$/,
    "",
  );
  return {
    app,
    universalUrl: buildUniversalLink(target, options),
    schemeUrl: buildCustomSchemeLink(target, options),
    webPath,
    fallbackUrl: `${fallbackOrigin}${webPath}`,
  };
}

export function buildCozySpatialPostLink(
  pin: SpatialPinTag,
  options: Omit<DeepLinkOptions, "app"> = {},
): DeepLinkPair {
  return buildDeepLinkPair(
    {
      type: "spatial_pin",
      brandHandle: pin.brandHandle,
      productId: pin.productId,
      postId: pin.postId,
      pinId: pin.id,
      coordinates: { x: clampPercent(pin.x), y: clampPercent(pin.y) },
      sourceApp: "cozy",
    },
    { ...options, app: "cozy" },
  );
}

export function buildCritterverseItemLink(
  productId: string,
  options: { brandHandle?: string; batchId?: string; chipUid?: string } & Omit<
    DeepLinkOptions,
    "app"
  > = {},
): DeepLinkPair {
  return buildDeepLinkPair(
    {
      type: options.chipUid ? "nfc_tap" : options.batchId ? "drop" : "product",
      brandHandle: options.brandHandle,
      productId,
      batchId: options.batchId,
      chipUid: options.chipUid,
      sourceApp: "critterverse",
    },
    { app: "critterverse", originOverride: options.originOverride, schemeOverride: options.schemeOverride, fallbackOrigin: options.fallbackOrigin },
  );
}

function isDeepLinkApp(value: string): value is DeepLinkApp {
  return value === "makerverse" || value === "cozy" || value === "critterverse";
}

function inferAppFromHost(host: string): DeepLinkApp | null {
  const lower = host.toLowerCase();
  if (lower.startsWith("cozy")) return "cozy";
  if (lower.startsWith("critterverse")) return "critterverse";
  if (lower.startsWith("makerverse")) return "makerverse";
  return null;
}

const VALID_TYPES: ReadonlySet<DeepLinkTargetType> = new Set([
  "brand",
  "product",
  "drop",
  "spatial_pin",
  "nfc_tap",
  "hold",
]);

/**
 * Safely parses a Makerverse / Cozy / Critterverse Universal Link or custom URI scheme.
 * Returns `null` for disallowed schemes, untrusted hosts, or malformed payloads.
 */
export function parseDeepLink(
  rawUrl: string,
  options: { allowedHosts?: readonly string[] } = {},
): ParsedDeepLink | null {
  if (!rawUrl || typeof rawUrl !== "string") return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || /[\r\n\0]/.test(trimmed)) return null;

  // Reject path traversal sequences before URL normalization collapses them
  const withoutQuery = trimmed.split(/[?#]/, 1)[0];
  if (/(^|[\\/])\.\.([\\/]|$)|%2e%2e|\\/i.test(withoutQuery.replace(/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//, ""))) {
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  const protocol = parsed.protocol.replace(/:$/, "").toLowerCase();
  const isUniversal = protocol === "https" || protocol === "http";
  const allowedHosts = options.allowedHosts ?? DEFAULT_ALLOWED_DEEP_LINK_HOSTS;

  let app: DeepLinkApp;
  let type: DeepLinkTargetType = "brand";
  let brandHandle: string | undefined;

  if (isUniversal) {
    if (!allowedHosts.includes(parsed.hostname.toLowerCase())) {
      return null;
    }
    app = inferAppFromHost(parsed.hostname) ?? "makerverse";
    const segments = parsed.pathname.split("/").filter(Boolean);
    if (segments.some((s) => s === ".." || s.includes("\\"))) {
      return null;
    }
    let first: string | undefined;
    if (segments[0]) {
      try {
        first = decodeURIComponent(segments[0]);
      } catch {
        return null;
      }
    }
    if (first && !["products", "drops", "spatial", "verify", "holds"].includes(first)) {
      brandHandle = first.replace(/^@/, "");
    }
  } else if (isDeepLinkApp(protocol)) {
    app = protocol;
    const candidateType = parsed.hostname.toLowerCase() as DeepLinkTargetType;
    if (VALID_TYPES.has(candidateType)) {
      type = candidateType;
    }
    brandHandle = parsed.searchParams.get("brand")?.replace(/^@/, "") || undefined;
  } else {
    return null;
  }

  const query: Record<string, string> = {};
  parsed.searchParams.forEach((value, key) => {
    if (!FORBIDDEN_PARAM_KEYS.has(key.toLowerCase())) {
      query[key] = value;
    }
  });

  if (isUniversal) {
    if (query.post || query.pin || (query.x !== undefined && query.y !== undefined)) {
      type = "spatial_pin";
    } else if (query.uid) {
      type = "nfc_tap";
    } else if (query.hold) {
      type = "hold";
    } else if (query.batch) {
      type = "drop";
    } else if (query.product) {
      type = "product";
    } else {
      type = "brand";
    }
  }

  let coordinates: SpatialPoint | undefined;
  if (query.x !== undefined && query.y !== undefined) {
    const x = Number(query.x);
    const y = Number(query.y);
    if (isValidSpatialCoordinate({ x, y })) {
      coordinates = { x, y };
    }
  }

  const sourceCandidate = query.src?.toLowerCase();
  const sourceApp = sourceCandidate && isDeepLinkApp(sourceCandidate) ? sourceCandidate : undefined;

  return {
    raw: trimmed,
    protocol,
    isUniversal,
    app,
    type,
    brandHandle,
    productId: query.product,
    batchId: query.batch,
    postId: query.post,
    pinId: query.pin,
    holdId: query.hold,
    chipUid: query.uid,
    coordinates,
    sourceApp,
    query,
  };
}
