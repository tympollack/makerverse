import { describe, expect, it } from "vitest";
import {
  createProvenanceWatermarkPayload,
  resetProvenanceKeyMaterialCacheForTests,
  signProvenancePayload,
} from "@/lib/provenance/serverWatermark";
import {
  canonicalizeProvenancePayload,
  verifyProvenanceWatermark,
} from "@/lib/provenance/watermark";

function payload() {
  return createProvenanceWatermarkPayload({
    productId: "prod-1",
    sku: "FC-BLT-K1-001",
    title: "Blackened Copper Keyring — Gen 1",
    priceCents: 14_800,
    chipTier: "NTAG424_DNA",
    chipUids: ["04:A3:F2:11:8E:2C:80"],
    issuedAt: "2026-11-30T12:00:00.000Z",
    artistAttribution: "Studio example",
    versionTag: "v1.0",
  });
}

describe("provenance watermarking", () => {
  it("canonicalizes object keys deterministically", () => {
    const first = canonicalizeProvenancePayload(payload());
    const second = canonicalizeProvenancePayload(payload());
    expect(first).toBe(second);
  });

  it("signs and verifies a catalog provenance watermark offline", async () => {
    resetProvenanceKeyMaterialCacheForTests();
    const unsigned = payload();
    const watermark = signProvenancePayload(unsigned);

    await expect(verifyProvenanceWatermark(unsigned, watermark)).resolves.toEqual({ valid: true });
    await expect(
      verifyProvenanceWatermark(unsigned, watermark, { pinnedPublicKey: watermark.publicKey }),
    ).resolves.toEqual({ valid: true });
  });

  it("rejects tampered payload data", async () => {
    resetProvenanceKeyMaterialCacheForTests();
    const unsigned = payload();
    const watermark = signProvenancePayload(unsigned);
    const tampered = { ...unsigned, priceCents: unsigned.priceCents - 100 };

    await expect(verifyProvenanceWatermark(tampered, watermark)).resolves.toEqual({
      valid: false,
      reason: "signature_mismatch",
    });
  });

  it("rejects a substituted public key when a pinned key is configured", async () => {
    resetProvenanceKeyMaterialCacheForTests();
    const unsigned = payload();
    const watermark = signProvenancePayload(unsigned);

    await expect(
      verifyProvenanceWatermark(unsigned, watermark, { pinnedPublicKey: "different-key" }),
    ).resolves.toEqual({ valid: false, reason: "untrusted_public_key" });
  });
});
