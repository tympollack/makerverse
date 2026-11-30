import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { GET as getPosCatalog } from "../pos/catalog/route";
import { verifyProvenanceWatermark } from "@/lib/provenance/watermark";

describe("POS catalog API", () => {
  it("rejects unauthenticated catalog reads", async () => {
    const res = await getPosCatalog(new NextRequest("http://localhost:3000/api/pos/catalog"));
    expect(res.status).toBe(401);
  });

  it("returns signed catalog items without exposing chip secret keys", async () => {
    const res = await getPosCatalog(new NextRequest("http://localhost:3000/api/pos/catalog", {
      headers: { authorization: "Bearer demo_service_key" },
    }));

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(typeof body.catalogVersion).toBe("string");
    expect(Array.isArray(body.items)).toBe(true);
    expect(body.items.length).toBeGreaterThan(0);

    const first = body.items[0];
    expect(first.provenance?.payload?.sku).toBe(first.sku);
    expect(first.provenance?.watermark?.signature).toBeTruthy();
    expect(JSON.stringify(first)).not.toContain("cmac_secret_key");
    await expect(
      verifyProvenanceWatermark(first.provenance.payload, first.provenance.watermark),
    ).resolves.toEqual({ valid: true });
  });
});
