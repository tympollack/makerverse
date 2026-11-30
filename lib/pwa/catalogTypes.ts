import type {
  ProvenanceWatermark,
  ProvenanceWatermarkPayload,
} from "@/lib/provenance/watermark";

export interface POSCatalogChip {
  uid: string;
  lockStatus: string;
  mintStatus: string;
}

export interface POSCatalogBaseItem {
  id: string;
  sku: string;
  title: string;
  priceCents: number;
  stock: number;
  maxStock: number;
  chipTier: string;
  coSignRequired: boolean;
  imageUrl?: string | null;
  artistAttribution?: string;
  versionTag?: string;
  parentSku?: string;
  updatedAt?: string;
  chips: POSCatalogChip[];
}

export interface POSCatalogItem extends POSCatalogBaseItem {
  provenance: {
    payload: ProvenanceWatermarkPayload;
    watermark: ProvenanceWatermark;
  };
}

export interface POSCatalogResponse {
  generatedAt: string;
  catalogVersion: string;
  items: POSCatalogItem[];
}
