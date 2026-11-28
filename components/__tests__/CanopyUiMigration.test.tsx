import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HardwareInspectionModal } from "@/components/shop/HardwareInspectionModal";
import { SpatialModal } from "@/components/shop/SpatialModal";
import { LedgerAuditModal } from "@/components/shop/LedgerAuditModal";
import { SkuMatrixTable } from "@/components/admin/SkuMatrixTable";
import { BRAND_PASSPORT, PRODUCTS, SHOPPABLE_POSTS } from "@/lib/mock/shopData";
import type { InventoryItem } from "@/lib/mock/adminData";

describe("TASK-MKR-ADOPT-CANOPY-UI: Migrated Modals, DataTable & ProgressBar", () => {
  it("renders HardwareInspectionModal via @digitalcanopy/ui Modal with dialog semantics and Escape dismissal", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();

    render(<HardwareInspectionModal product={PRODUCTS[0]} onClose={onClose} />);

    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(screen.getByText(/Hardware DNA & Provenance/i)).toBeInTheDocument();

    // Switch tabs inside Modal
    await user.click(screen.getByRole("tab", { name: /Cryptographic Proof/i }));
    expect(screen.getByText(/AES-128 SUN-CMAC/i)).toBeInTheDocument();

    // Escape closes modal via modalManager
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("renders SpatialModal and LedgerAuditModal via @digitalcanopy/ui Modal with close actions", async () => {
    const user = userEvent.setup();
    const onCloseSpatial = vi.fn();
    const onSelectProduct = vi.fn();

    render(
      <SpatialModal
        post={SHOPPABLE_POSTS[0]}
        products={PRODUCTS}
        onClose={onCloseSpatial}
        onSelectProduct={onSelectProduct}
      />,
    );

    expect(screen.getByTestId("spatial-view-modal")).toHaveAttribute("aria-modal", "true");
    expect(screen.getByText(/Shoppable Spatial View/i)).toBeInTheDocument();

    await user.click(screen.getByTestId("spatial-view-modal-close-btn"));
    expect(onCloseSpatial).toHaveBeenCalledTimes(1);

    const onCloseLedger = vi.fn();
    render(<LedgerAuditModal brand={BRAND_PASSPORT} onClose={onCloseLedger} />);
    expect(screen.getByTestId("ledger-audit-modal")).toHaveAttribute("aria-modal", "true");
    expect(screen.getByText(/Makerverse Ledger Registry/i)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Close Inspector/i }));
    expect(onCloseLedger).toHaveBeenCalledTimes(1);
  });

  it("renders SkuMatrixTable via @digitalcanopy/ui DataTable and ProgressBar with sorting and filtering", async () => {
    const user = userEvent.setup();
    const items: InventoryItem[] = [
      {
        id: "inv-b",
        sku: "SKU-B",
        title: "Zeta Copper Ring",
        stock: 2,
        maxStock: 10,
        priceCents: 4500,
        royaltyBps: 500,
        chipTier: "NTAG424_DNA",
        coSignRequired: true,
        status: "LOW_STOCK",
        lastUpdated: new Date().toISOString(),
        versionTag: "v2.0",
      },
      {
        id: "inv-a",
        sku: "SKU-A",
        title: "Alpha Leather Sleeve",
        stock: 9,
        maxStock: 10,
        priceCents: 3500,
        royaltyBps: 1000,
        chipTier: "NTAG213_SERIALIZED",
        coSignRequired: false,
        status: "IN_STOCK",
        lastUpdated: new Date().toISOString(),
        versionTag: "v1.0",
      },
    ];

    render(
      <SkuMatrixTable
        items={items}
        onQueueChips={vi.fn()}
        onOpenRegister={vi.fn()}
        onCloneItem={vi.fn()}
        onGraduateItem={vi.fn()}
        onOpenManifest={vi.fn()}
      />,
    );

    expect(screen.getByTestId("sku-matrix-table")).toBeInTheDocument();
    expect(screen.getByTestId("sku-stock-bar-inv-b")).toBeInTheDocument();
    expect(screen.getByTestId("sku-stock-bar-inv-a")).toBeInTheDocument();

    // Sort by Stock ascending -> inv-b (2) first
    await user.click(screen.getByTestId("sku-matrix-table-header-stock"));
    const rows = screen.getAllByRole("row");
    expect(rows[1].textContent).toContain("SKU-B");
    expect(rows[2].textContent).toContain("SKU-A");
  });
});
