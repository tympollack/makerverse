import {
  INVENTORY_ITEMS,
  IS_MOCK_ENABLED,
  NFC_BATCH_QUEUE,
} from "@/lib/mock/adminData";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/server";
import type { POSCatalogBaseItem, POSCatalogChip } from "@/lib/pwa/catalogTypes";

function normalizeHardwareTier(tier: string | null | undefined): string {
  return tier === "NTAG424_DNA_CMAC" ? "NTAG424_DNA" : tier || "QR_REGISTRY";
}

function hardwareSpec(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function mockCatalogItems(): POSCatalogBaseItem[] {
  return INVENTORY_ITEMS.map((item) => ({
    id: item.id,
    sku: item.sku,
    title: item.title,
    priceCents: item.priceCents ?? 2500,
    stock: item.stock,
    maxStock: item.maxStock,
    chipTier: item.chipTier,
    coSignRequired: item.coSignRequired,
    artistAttribution: item.artistAttribution,
    versionTag: item.versionTag,
    parentSku: item.parentSku,
    updatedAt: item.lastUpdated,
    chips: NFC_BATCH_QUEUE.filter((chip) => chip.assignedSku === item.sku).map((chip) => ({
      uid: chip.uid,
      lockStatus: chip.lockState,
      mintStatus: chip.encodedAt ? "MINTED_INITIAL" : "UNCLAIMED",
    })),
  }));
}

/**
 * Reads the authoritative vendor catalog for booth POS use.
 *
 * This path deliberately never selects physical_chips.cmac_secret_key. Chip
 * secrets remain server/database owned and are not part of offline catalog data.
 */
export async function getPOSCatalogItems(): Promise<POSCatalogBaseItem[]> {
  const supabase = getSupabaseServiceRoleClient();
  if (!supabase) {
    return IS_MOCK_ENABLED ? mockCatalogItems() : [];
  }

  const { data: products, error: productsError } = await (supabase.from("products" as any) as any)
    .select("id,title,sku,price_cents,stock_quantity,max_stock,hardware_tier,co_sign_required,image_url,hardware_spec,updated_at,created_at")
    .order("updated_at", { ascending: false });

  if (productsError) {
    throw new Error(`Failed to load POS catalog products: ${productsError.message}`);
  }

  const rows = (products ?? []) as any[];
  const productIds = rows.map((product) => product.id);
  const chipsByProduct = new Map<string, POSCatalogChip[]>();

  if (productIds.length > 0) {
    const { data: chips, error: chipsError } = await (supabase.from("physical_chips" as any) as any)
      .select("uid,product_id,lock_status,mint_status")
      .in("product_id", productIds);

    if (chipsError) {
      throw new Error(`Failed to load POS catalog chip assignments: ${chipsError.message}`);
    }

    for (const chip of chips ?? []) {
      if (!chip.product_id) continue;
      const list = chipsByProduct.get(chip.product_id) ?? [];
      list.push({
        uid: chip.uid,
        lockStatus: chip.lock_status,
        mintStatus: chip.mint_status,
      });
      chipsByProduct.set(chip.product_id, list);
    }
  }

  return rows.map((product) => {
    const spec = hardwareSpec(product.hardware_spec);
    return {
      id: product.id,
      sku: product.sku,
      title: product.title,
      priceCents: product.price_cents,
      stock: product.stock_quantity,
      maxStock: product.max_stock,
      chipTier: normalizeHardwareTier(product.hardware_tier),
      coSignRequired: product.co_sign_required,
      imageUrl: product.image_url,
      artistAttribution: typeof spec.artistAttribution === "string" ? spec.artistAttribution : undefined,
      versionTag: typeof spec.versionTag === "string" ? spec.versionTag : undefined,
      parentSku: typeof spec.parentSku === "string" ? spec.parentSku : undefined,
      updatedAt: product.updated_at || product.created_at,
      chips: chipsByProduct.get(product.id) ?? [],
    };
  });
}
