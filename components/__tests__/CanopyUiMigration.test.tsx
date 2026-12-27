import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HardwareInspectionModal } from "@/components/shop/HardwareInspectionModal";
import { SpatialModal } from "@/components/shop/SpatialModal";
import { LedgerAuditModal } from "@/components/shop/LedgerAuditModal";
import { SkuMatrixTable } from "@/components/admin/SkuMatrixTable";
import { ProductRegistrationDrawer } from "@/components/admin/ProductRegistrationDrawer";
import { MakerverseFooter } from "@/components/ui/MakerverseFooter";
import { ModalShell } from "@digitalcanopy/ui/web";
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

  it("portals ProductRegistrationDrawer to document.body, traps Tab, coordinates stacked scroll locks, and closes topmost on Escape", async () => {
    const user = userEvent.setup();
    const onCloseDrawer = vi.fn();
    const onCloseModal = vi.fn();

    const { container, rerender } = render(
      <div>
        <ProductRegistrationDrawer
          isOpen
          onClose={onCloseDrawer}
          onRegisterProduct={vi.fn()}
        />
        <ModalShell isOpen={false} onClose={onCloseModal} title="Stacked Dialog">
          <p>Topmost content</p>
        </ModalShell>
      </div>,
    );

    const dialog = screen.getByRole("dialog", { name: /Register Product & Mint SKU/i });
    expect(dialog).toHaveAttribute("aria-modal", "true");
    // Portaled outside component container into document.body
    expect(container.contains(dialog)).toBe(false);
    expect(document.body.contains(dialog)).toBe(true);
    expect(document.body.style.overflow).toBe("hidden");

    const form = dialog.querySelector("form");
    expect(form?.className).toContain("overscroll-contain");
    expect(form?.className).toContain("scrollbar-thin");

    // Ctrl+wheel / Meta+wheel zoom gestures must not be cancelled at scroll boundaries
    const ctrlWheelEvent = new WheelEvent("wheel", {
      deltaY: -100,
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    form?.dispatchEvent(ctrlWheelEvent);
    expect(ctrlWheelEvent.defaultPrevented).toBe(false);

    const metaWheelEvent = new WheelEvent("wheel", {
      deltaY: -100,
      metaKey: true,
      bubbles: true,
      cancelable: true,
    });
    form?.dispatchEvent(metaWheelEvent);
    expect(metaWheelEvent.defaultPrevented).toBe(false);

    // Ordinary wheel scrolling at the top boundary remains contained
    const normalWheelEvent = new WheelEvent("wheel", {
      deltaY: -100,
      bubbles: true,
      cancelable: true,
    });
    form?.dispatchEvent(normalWheelEvent);
    expect(normalWheelEvent.defaultPrevented).toBe(true);

    await waitFor(() => {
      expect(dialog.contains(document.activeElement)).toBe(true);
    });

    await user.tab();
    expect(dialog.contains(document.activeElement)).toBe(true);

    // Stack a second modal on top; Escape dismisses only the topmost modal and keeps scroll lock
    rerender(
      <div>
        <ProductRegistrationDrawer
          isOpen
          onClose={onCloseDrawer}
          onRegisterProduct={vi.fn()}
        />
        <ModalShell isOpen onClose={onCloseModal} title="Stacked Dialog">
          <p>Topmost content</p>
        </ModalShell>
      </div>,
    );

    fireEvent.keyDown(window, { key: "Escape" });
    expect(onCloseModal).toHaveBeenCalledTimes(1);
    expect(onCloseDrawer).toHaveBeenCalledTimes(0);

    // Closing the stacked modal while drawer stays open preserves body scroll lock
    rerender(
      <div>
        <ProductRegistrationDrawer
          isOpen
          onClose={onCloseDrawer}
          onRegisterProduct={vi.fn()}
        />
        <ModalShell isOpen={false} onClose={onCloseModal} title="Stacked Dialog">
          <p>Topmost content</p>
        </ModalShell>
      </div>,
    );
    expect(document.body.style.overflow).toBe("hidden");

    // Verify Escape now closes the drawer and releases scroll lock on unmount/close
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onCloseDrawer).toHaveBeenCalledTimes(1);

    rerender(<div />);
    expect(document.body.style.overflow).toBe("");
  });

  it("renders MakerverseFooter via @digitalcanopy/ui/web SiteFooter with ecosystem and internal links", () => {
    render(<MakerverseFooter />);

    const footer = screen.getByRole("contentinfo");
    expect(footer).toBeInTheDocument();
    expect(screen.getByText("MAKERVERSE")).toBeInTheDocument();

    const flagshipLink = screen.getByRole("link", { name: /Flagship Drop/i });
    expect(flagshipLink).toHaveAttribute("href", "/get-bent");
    expect(flagshipLink).not.toHaveAttribute("target", "_blank");

    const vendorLink = screen.getByRole("link", { name: /Vendor Studio/i });
    expect(vendorLink).toHaveAttribute("href", "/vendor");
    expect(vendorLink).not.toHaveAttribute("target", "_blank");

    const canopyLink = screen.getByRole("link", { name: "The Digital Canopy" });
    expect(canopyLink).toHaveAttribute("href", "https://www.sunshade.icu");
    expect(canopyLink).toHaveAttribute("target", "_blank");
    expect(canopyLink).toHaveAttribute("rel", "noopener noreferrer");

    const allLinks = screen.getAllByRole("link");
    for (const link of allLinks) {
      expect(link.getAttribute("href")).not.toBe("#");
    }
  });
});
