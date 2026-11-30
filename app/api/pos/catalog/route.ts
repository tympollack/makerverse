import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { verifyAdminAuth } from "@/lib/auth/adminAuth";
import { getPOSCatalogItems } from "@/lib/db/posCatalog";
import {
  createProvenanceWatermarkPayload,
  signProvenancePayload,
} from "@/lib/provenance/serverWatermark";
import { canonicalizeProvenancePayload } from "@/lib/provenance/watermark";
import type { POSCatalogResponse } from "@/lib/pwa/catalogTypes";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const auth = await verifyAdminAuth(request);
  if (!auth.authorized) {
    return NextResponse.json({ error: auth.error }, { status: auth.status || 401 });
  }

  try {
    const generatedAt = new Date().toISOString();
    const baseItems = await getPOSCatalogItems();
    const items = baseItems.map((item) => {
      const payload = createProvenanceWatermarkPayload({
        productId: item.id,
        sku: item.sku,
        title: item.title,
        priceCents: item.priceCents,
        chipTier: item.chipTier,
        chipUids: item.chips.map((chip) => chip.uid),
        issuedAt: item.updatedAt || generatedAt,
        artistAttribution: item.artistAttribution,
        versionTag: item.versionTag,
        parentSku: item.parentSku,
      });

      return {
        ...item,
        provenance: {
          payload,
          watermark: signProvenancePayload(payload),
        },
      };
    });

    const catalogVersion = crypto
      .createHash("sha256")
      .update(items.map((item) => canonicalizeProvenancePayload(item.provenance.payload)).join("\n"))
      .digest("hex");

    const body: POSCatalogResponse = {
      generatedAt,
      catalogVersion,
      items,
    };

    return NextResponse.json(body, {
      headers: {
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to load POS catalog";
    const status = message.includes("PROVENANCE_PRIVATE_KEY") ? 503 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
