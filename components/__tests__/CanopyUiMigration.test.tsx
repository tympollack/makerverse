import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HardwareInspectionModal } from "@/components/shop/HardwareInspectionModal";
import { SpatialModal } from "@/components/shop/SpatialModal";
import { LedgerAuditModal } from "@/components/shop/LedgerAuditModal";
import { SkuMatrixTable } from "@/components/admin/SkuMatrixTable";
import { ProductRegistrationDrawer } from "@/components/admin/ProductRegistrationDrawer";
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

    // Initial order has SKU-A (stock 9) first; keyboard Enter on Stock sort button sorts ascending -> SKU-B first
    const initialRows = screen.getAllByRole("row");
    expect(initialRows[1].textContent).toContain("SKU-A");

    const stockSortBtn = screen.getByRole("button", { name: /Sort by Stock \/ Batch/i });
    stockSortBtn.focus();
    expect(stockSortBtn).toHaveFocus();
    await user.keyboard("{Enter}");

    const ascRows = screen.getAllByRole("row");
    expect(ascRows[1].textContent).toContain("SKU-B");
    expect(ascRows[2].textContent).toContain("SKU-A");

    // Second keyboard Enter switches to descending -> SKU-A returns first
    await user.keyboard("{Enter}");
    const descRows = screen.getAllByRole("row");
    expect(descRows[1].textContent).toContain("SKU-A");
    expect(descRows[2].textContent).toContain("SKU-B");
  });

  it("moves focus inside and traps Tab within ProductRegistrationDrawer, closing on Escape", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();

    render(
      <ProductRegistrationDrawer
        isOpen
        onClose={onClose}
        onRegisterProduct={vi.fn()}
      />,
    );

    const dialog = screen.getByRole("dialog", { name: /Register Product & Mint SKU/i });
    expect(dialog).toHaveAttribute("aria-modal", "true");

    await waitFor(() => {
      expect(dialog.contains(document.activeElement)).toBe(true);
    });

    await user.tab();
    expect(dialog.contains(document.activeElement)).toBe(true);

    // Verify Escape closes drawer
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
