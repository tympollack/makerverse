import { IS_MOCK_ENABLED } from "@/lib/mock/adminData";
import type { VerifiedPOSCatalogItem } from "@/lib/pwa/offlineCatalog";
import type { ProvenanceVerificationResult } from "@/lib/provenance/watermark";

export function createPOSTransactionId(): string {
  if (globalThis.crypto?.randomUUID) {
    return globalThis.crypto.randomUUID();
  }

  const bytes = new Uint8Array(16);
  globalThis.crypto?.getRandomValues?.(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export interface CustomerProfile {
  handle: string;
  name: string;
  address: string;
  tier: "Gold Craftsman" | "Founding Patron" | "Verified Member";
  tierBadge: string;
  discountBps: number;
}

export const MOCK_CUSTOMERS: CustomerProfile[] = [
  {
    handle: "@ironwood_maren",
    name: "Maren Vance",
    address: "0x8f2A...1cD9",
    tier: "Gold Craftsman",
    tierBadge: "bg-amber-500/15 text-amber-300 border-amber-500/30",
    discountBps: 500,
  },
  {
    handle: "@threadline_co",
    name: "Elena Rostova",
    address: "0x3cB7...F440",
    tier: "Founding Patron",
    tierBadge: "bg-violet-500/15 text-violet-300 border-violet-500/30",
    discountBps: 750,
  },
  {
    handle: "@dustpan_studios",
    name: "Liam O'Connor",
    address: "0x1Ab9...88D2",
    tier: "Verified Member",
    tierBadge: "bg-cyan-500/15 text-cyan-300 border-cyan-500/30",
    discountBps: 0,
  },
];

export interface HighTouchItem {
  id: string;
  sku: string;
  title: string;
  price: number;
  chipTier: string;
  chipUid: string;
  cmac: string;
  stakingSharePct: number;
  verification?: ProvenanceVerificationResult;
}

const MOCK_HIGH_TOUCH_CATALOG: HighTouchItem[] = [
  {
    id: "ht_001",
    sku: "FC-BLT-K1-001",
    title: "Blackened Copper Keyring — Gen 1",
    price: 14800,
    chipTier: "NTAG424_DNA",
    chipUid: "04:A3:F2:11:8E:2C:80",
    cmac: "3A9F1C2E4B8D7F60",
    stakingSharePct: 5,
  },
  {
    id: "ht_002",
    sku: "FC-LTH-WLT-003",
    title: "Bridle Leather Bifold — Horween #003",
    price: 21000,
    chipTier: "NTAG424_DNA",
    chipUid: "04:B7:E1:22:3D:4A:91",
    cmac: "C1A2B3D4E5F67890",
    stakingSharePct: 5,
  },
  {
    id: "ht_003",
    sku: "FC-DM-KNFE-088",
    title: "Damascus Pocket Blade — Walnut Grip",
    price: 34000,
    chipTier: "NTAG424_DNA",
    chipUid: "04:E5:F3:55:2A:9D:C4",
    cmac: "FF00AA11CC22DD33",
    stakingSharePct: 4,
  },
];

export const FALLBACK_HIGH_TOUCH_CATALOG = IS_MOCK_ENABLED ? MOCK_HIGH_TOUCH_CATALOG : [];

export function catalogItemToHighTouch(item: VerifiedPOSCatalogItem): HighTouchItem {
  return {
    id: item.id,
    sku: item.sku,
    title: item.title,
    price: item.priceCents,
    chipTier: item.chipTier,
    chipUid: item.chips[0]?.uid || "UNASSIGNED",
    cmac: "",
    stakingSharePct: 0,
    verification: item.verification,
  };
}

export function isHighTouchCatalogItem(item: VerifiedPOSCatalogItem): boolean {
  return item.chipTier === "NTAG424_DNA" || (item.priceCents >= 10_000 && item.coSignRequired);
}

export interface LowTouchItem {
  id: string;
  sku: string;
  title: string;
  price: number;
  qty: number;
  chipUid?: string;
}

const MOCK_LOW_TOUCH_ITEMS: LowTouchItem[] = [
  { id: "lt_001", sku: "FC-MTL-PNT-007", title: 'Makers Pennant — 3" Steel Stamp', price: 2200, qty: 2 },
  { id: "lt_002", sku: "FC-CPR-CFF-LNK-011", title: "Copper Coffee Link Bracelet", price: 7800, qty: 1 },
  { id: "lt_003", sku: "FC-LTH-CRD-ORG-014", title: "Veg-Tan Cord Organizer — 3-Pack", price: 1600, qty: 3 },
  { id: "lt_004", sku: "FC-BRS-PNT-022", title: "Brass Studio Monogram Pin", price: 3500, qty: 0 },
];

export const FALLBACK_LOW_TOUCH_ITEMS = IS_MOCK_ENABLED ? MOCK_LOW_TOUCH_ITEMS : [];

export function catalogItemToLowTouch(item: VerifiedPOSCatalogItem): LowTouchItem {
  return {
    id: item.id,
    sku: item.sku,
    title: item.title,
    price: item.priceCents,
    qty: 0,
    chipUid: item.chips[0]?.uid,
  };
}
