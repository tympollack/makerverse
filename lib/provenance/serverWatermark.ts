import crypto from "node:crypto";
import {
  canonicalizeProvenancePayload,
  PROVENANCE_SIGNATURE_ALGORITHM,
  PROVENANCE_WATERMARK_SCHEMA,
  type ProvenanceWatermark,
  type ProvenanceWatermarkPayload,
} from "@/lib/provenance/watermark";

interface ProvenanceKeyMaterial {
  privateKey: crypto.KeyObject;
  publicKeyBase64: string;
  keyId: string;
  ephemeral: boolean;
}

let cachedKeyMaterial: ProvenanceKeyMaterial | null = null;

function decodeEnvKey(value: string): Buffer {
  const compact = value.trim().replace(/\s+/g, "");
  return Buffer.from(compact, "base64");
}

function buildKeyMaterial(): ProvenanceKeyMaterial {
  const privateKeyEnv = process.env.MAKERVERSE_PROVENANCE_PRIVATE_KEY;
  const publicKeyEnv = process.env.MAKERVERSE_PROVENANCE_PUBLIC_KEY;

  if (privateKeyEnv && publicKeyEnv) {
    const privateKey = crypto.createPrivateKey({
      key: decodeEnvKey(privateKeyEnv),
      format: "der",
      type: "pkcs8",
    });
    const publicKeyBuffer = decodeEnvKey(publicKeyEnv);
    const keyId = crypto.createHash("sha256").update(publicKeyBuffer).digest("hex").slice(0, 16);
    return {
      privateKey,
      publicKeyBase64: publicKeyBuffer.toString("base64"),
      keyId,
      ephemeral: false,
    };
  }

  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "MAKERVERSE_PROVENANCE_PRIVATE_KEY and MAKERVERSE_PROVENANCE_PUBLIC_KEY are required in production",
    );
  }

  const { privateKey, publicKey } = crypto.generateKeyPairSync("ec", {
    namedCurve: "prime256v1",
    publicKeyEncoding: {
      type: "spki",
      format: "der",
    },
    privateKeyEncoding: {
      type: "pkcs8",
      format: "der",
    },
  });

  const publicKeyBuffer = Buffer.isBuffer(publicKey) ? publicKey : Buffer.from(publicKey);
  return {
    privateKey: crypto.createPrivateKey({
      key: Buffer.isBuffer(privateKey) ? privateKey : Buffer.from(privateKey),
      format: "der",
      type: "pkcs8",
    }),
    publicKeyBase64: publicKeyBuffer.toString("base64"),
    keyId: crypto.createHash("sha256").update(publicKeyBuffer).digest("hex").slice(0, 16),
    ephemeral: true,
  };
}

export function getProvenanceKeyMaterial(): ProvenanceKeyMaterial {
  if (!cachedKeyMaterial) {
    cachedKeyMaterial = buildKeyMaterial();
  }
  return cachedKeyMaterial;
}

export function createProvenanceWatermarkPayload(input: {
  productId: string;
  sku: string;
  title: string;
  priceCents: number;
  chipTier: string;
  chipUids?: string[];
  issuedAt?: string;
  artistAttribution?: string;
  versionTag?: string;
  parentSku?: string;
}): ProvenanceWatermarkPayload {
  return {
    schema: PROVENANCE_WATERMARK_SCHEMA,
    productId: input.productId,
    sku: input.sku,
    title: input.title,
    priceCents: input.priceCents,
    chipTier: input.chipTier,
    chipUids: [...(input.chipUids ?? [])].sort(),
    issuedAt: input.issuedAt ?? new Date().toISOString(),
    artistAttribution: input.artistAttribution,
    versionTag: input.versionTag,
    parentSku: input.parentSku,
  };
}

export function signProvenancePayload(payload: ProvenanceWatermarkPayload): ProvenanceWatermark {
  const keys = getProvenanceKeyMaterial();
  const canonicalPayload = canonicalizeProvenancePayload(payload);
  const signature = crypto.sign("sha256", Buffer.from(canonicalPayload, "utf8"), {
    key: keys.privateKey,
    dsaEncoding: "ieee-p1363",
  });

  return {
    algorithm: PROVENANCE_SIGNATURE_ALGORITHM,
    publicKey: keys.publicKeyBase64,
    signature: signature.toString("base64"),
    signedAt: new Date().toISOString(),
    keyId: keys.keyId,
  };
}

export function resetProvenanceKeyMaterialCacheForTests(): void {
  cachedKeyMaterial = null;
}
