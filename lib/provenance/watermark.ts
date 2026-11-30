export const PROVENANCE_WATERMARK_SCHEMA = "makerverse.provenance.v1";
export const PROVENANCE_SIGNATURE_ALGORITHM = "ECDSA_P256_SHA256";

export interface ProvenanceWatermarkPayload {
  schema: typeof PROVENANCE_WATERMARK_SCHEMA;
  productId: string;
  sku: string;
  title: string;
  priceCents: number;
  chipTier: string;
  chipUids: string[];
  issuedAt: string;
  artistAttribution?: string;
  versionTag?: string;
  parentSku?: string;
}

export interface ProvenanceWatermark {
  algorithm: typeof PROVENANCE_SIGNATURE_ALGORITHM;
  publicKey: string;
  signature: string;
  signedAt: string;
  keyId?: string;
}

export interface ProvenanceVerificationResult {
  valid: boolean;
  reason?: string;
}

export function canonicalizeProvenanceValue(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }

  if (Array.isArray(value)) {
    return `[${value.map((entry) => canonicalizeProvenanceValue(entry)).join(",")}]`;
  }

  const record = value as Record<string, unknown>;
  const entries = Object.keys(record)
    .filter((key) => record[key] !== undefined)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${canonicalizeProvenanceValue(record[key])}`);

  return `{${entries.join(",")}}`;
}

export function canonicalizeProvenancePayload(payload: ProvenanceWatermarkPayload): string {
  return canonicalizeProvenanceValue(payload);
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return globalThis.btoa(binary);
}

export function base64ToBytes(base64: string): Uint8Array<ArrayBuffer> {
  const binary = globalThis.atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

function getSubtleCrypto(): SubtleCrypto | null {
  return globalThis.crypto?.subtle ?? null;
}

/**
 * Verifies a provenance watermark without network access.
 *
 * When a pinned public key is configured it must match the watermark key. This
 * prevents a tampered offline cache from replacing both payload and key.
 */
export async function verifyProvenanceWatermark(
  payload: ProvenanceWatermarkPayload,
  watermark: ProvenanceWatermark,
  options: { pinnedPublicKey?: string } = {},
): Promise<ProvenanceVerificationResult> {
  if (payload.schema !== PROVENANCE_WATERMARK_SCHEMA) {
    return { valid: false, reason: "unsupported_schema" };
  }
  if (watermark.algorithm !== PROVENANCE_SIGNATURE_ALGORITHM) {
    return { valid: false, reason: "unsupported_algorithm" };
  }
  if (options.pinnedPublicKey && options.pinnedPublicKey !== watermark.publicKey) {
    return { valid: false, reason: "untrusted_public_key" };
  }

  const subtle = getSubtleCrypto();
  if (!subtle) {
    return { valid: false, reason: "webcrypto_unavailable" };
  }

  try {
    const publicKey = await subtle.importKey(
      "spki",
      base64ToBytes(watermark.publicKey),
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["verify"],
    );
    const canonicalPayload = canonicalizeProvenancePayload(payload);
    const payloadBytes = new TextEncoder().encode(canonicalPayload);
    const valid = await subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      publicKey,
      base64ToBytes(watermark.signature),
      payloadBytes,
    );

    return valid ? { valid: true } : { valid: false, reason: "signature_mismatch" };
  } catch {
    return { valid: false, reason: "verification_error" };
  }
}
