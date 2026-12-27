"use client";

import React, { useState } from "react";
import { Layers, Sparkles, ChevronRight, Clock } from "lucide-react";
import { Modal } from "@digitalcanopy/ui/web";
import { ProvenanceBadge } from "@/components/ui/ProvenanceBadge";
import { PriceTag } from "@/components/ui/MonoValue";
import { PRODUCTS, type Product, type ShoppablePost, type ShoppablePin } from "@/lib/mock/shopData";
import { cn, relativeTime } from "@/lib/utils";

function ShoppablePinMarker({
  pin,
  product,
  isHovered,
  onHover,
  onSelect,
}: {
  pin: ShoppablePin;
  product?: Product;
  isHovered: boolean;
  onHover: (pinId: string | null) => void;
  onSelect: (product: Product) => void;
}) {
  if (!product) return null;

  return (
    <div
      style={{ left: `${pin.x}%`, top: `${pin.y}%` }}
      className="absolute -translate-x-1/2 -translate-y-1/2 z-20"
      onMouseEnter={() => onHover(pin.id)}
      onMouseLeave={() => onHover(null)}
    >
      <span
        className={cn(
          "absolute inset-0 rounded-full bg-orange-500/40 pointer-events-none",
          isHovered ? "scale-150 opacity-0 transition-all" : "pin-pulse",
        )}
      />

      <button
        type="button"
        onClick={() => onSelect(product)}
        aria-label={`Inspect ${product.title}`}
        className={cn(
          "relative w-6 h-6 rounded-full border-2 flex items-center justify-center transition-all duration-200 cursor-pointer shadow-lg",
          isHovered
            ? "bg-[#B84A00] border-white scale-125 shadow-[0_0_20px_rgba(204,85,0,0.8)]"
            : "bg-black/75 border-orange-400 hover:bg-[#B84A00] hover:border-white",
        )}
      >
        <span className="w-1.5 h-1.5 rounded-full bg-white" />
      </button>

      {isHovered && (
        <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2.5 w-52 p-2.5 rounded-xl bg-[#141414]/95 border border-white/15 shadow-2xl backdrop-blur-xl pointer-events-none z-30">
          <div className="flex items-center justify-between gap-2 mb-1">
            <span className="text-[10px] font-mono text-orange-300 uppercase font-semibold truncate">
              {pin.label}
            </span>
            <PriceTag cents={product.price} className="text-[11px] font-bold" />
          </div>
          <p className="text-xs font-medium text-white truncate">{product.title}</p>
          <p className="text-[10px] font-mono text-cyan-300 mt-1 flex items-center gap-1">
            <span>Tap to inspect NFC DNA</span>
            <ChevronRight className="w-3 h-3" />
          </p>
        </div>
      )}
    </div>
  );
}

export interface SpatialModalProps {
  post: ShoppablePost;
  products?: Product[];
  onClose: () => void;
  onSelectProduct: (product: Product) => void;
}

export function SpatialModal({
  post,
  products = PRODUCTS,
  onClose,
  onSelectProduct,
}: SpatialModalProps) {
  const [hoveredPinId, setHoveredPinId] = useState<string | null>(null);

  return (
    <Modal
      isOpen={true}
      onClose={onClose}
      size="full"
      title="Shoppable Spatial View"
      subtitle={post.location}
      icon={
        <div className="w-8 h-8 rounded-lg bg-orange-500/15 border border-orange-500/30 flex items-center justify-center text-orange-400">
          <Layers className="w-4 h-4" />
        </div>
      }
      closeAriaLabel="Close spatial view modal"
      testID="spatial-view-modal"
      className="max-w-5xl w-full max-h-[90vh] h-auto rounded-2xl border border-white/15 bg-[#161616] shadow-2xl"
      headerClassName="px-6 py-4 border-b border-white/10 bg-[#1A1A1A]/90"
      bodyClassName="p-0 flex-1 overflow-y-auto scrollbar-thin grid grid-cols-1 lg:grid-cols-12 min-h-0"
    >
      {/* Spatial Canvas (Left) */}
      <div className="lg:col-span-8 bg-black/60 relative min-h-[340px] sm:min-h-[440px] flex items-center justify-center border-b lg:border-b-0 lg:border-r border-white/10 overflow-hidden">
        <div className="absolute inset-0 bg-gradient-to-br from-stone-900 via-[#1a1816] to-[#0d0d0d]">
          <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,_rgba(204,85,0,0.15),_transparent_75%)]" />
          <div
            className="absolute inset-0 opacity-10"
            style={{
              backgroundImage:
                "linear-gradient(rgba(255,255,255,0.2) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.2) 1px, transparent 1px)",
              backgroundSize: "48px 48px",
            }}
          />
        </div>

        <div className="text-center p-8 z-10 pointer-events-none opacity-40 select-none">
          <Sparkles className="w-12 h-12 text-orange-400/40 mx-auto mb-2" />
          <p className="font-mono text-xs text-white/65 uppercase tracking-widest">
            Physical Scene · {post.pins.length} Spatial Pins
          </p>
          <p className="text-[11px] text-white/65 mt-1 max-w-sm">
            Hover or tap pins in the coordinate space to view on-chain product provenance.
          </p>
        </div>

        {post.pins.map((pin) => {
          const product =
            products.find((p) => p.id === pin.productId) ||
            PRODUCTS.find((p) => p.id === pin.productId);
          return (
            <ShoppablePinMarker
              key={pin.id}
              pin={pin}
              product={product}
              isHovered={hoveredPinId === pin.id}
              onHover={setHoveredPinId}
              onSelect={(p) => {
                onClose();
                onSelectProduct(p);
              }}
            />
          );
        })}
      </div>

      {/* Linked Products Sidebar (Right) */}
      <div className="lg:col-span-4 p-5 sm:p-6 bg-[#161616] flex flex-col gap-4 overflow-y-auto scrollbar-thin">
        <div>
          <span className="text-[10px] font-mono text-orange-400 uppercase tracking-wider font-semibold">
            Tagged In This Scene
          </span>
          <p className="text-xs text-white/60 mt-1 leading-relaxed">{post.caption}</p>
        </div>

        <div className="space-y-3 flex-1">
          {post.pins.map((pin) => {
            const product =
              products.find((p) => p.id === pin.productId) ||
              PRODUCTS.find((p) => p.id === pin.productId);
            if (!product) return null;
            const isHovered = hoveredPinId === pin.id;

            return (
              <div
                key={pin.id}
                onMouseEnter={() => setHoveredPinId(pin.id)}
                onMouseLeave={() => setHoveredPinId(null)}
                onClick={() => {
                  onClose();
                  onSelectProduct(product);
                }}
                className={cn(
                  "w-full text-left p-3.5 rounded-xl border transition-all duration-200 cursor-pointer flex flex-col gap-2.5",
                  isHovered
                    ? "border-orange-500/50 bg-orange-500/10 shadow-[0_0_20px_rgba(204,85,0,0.15)]"
                    : "border-white/10 bg-white/5 hover:border-white/20 hover:bg-white/8",
                )}
              >
                <div className="flex items-center justify-between w-full">
                  <ProvenanceBadge tier={product.chipTier} compact showStatusDot={false} />
                  <PriceTag cents={product.price} className="text-sm font-bold" />
                </div>

                <div>
                  <p className="text-xs font-semibold text-white leading-tight">{product.title}</p>
                  <p className="font-mono text-[10px] text-white/65 mt-0.5">SKU: {product.sku}</p>
                </div>

                <div className="w-full flex items-center justify-between pt-2 border-t border-white/8 text-[11px] font-mono">
                  <span className="text-white/65">
                    {product.stock > 0 ? `${product.stock} available` : "Sold out"}
                  </span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onClose();
                      onSelectProduct(product);
                    }}
                    className="text-orange-400 hover:text-orange-300 flex items-center gap-1 font-medium cursor-pointer"
                  >
                    Inspect DNA <ChevronRight className="w-3 h-3" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        <div className="pt-3 border-t border-white/10 text-[11px] font-mono text-white/65 flex items-center gap-2">
          <Clock className="w-3.5 h-3.5 text-white/65" />
          <span>Captured {relativeTime(post.timestamp)}</span>
        </div>
      </div>
    </Modal>
  );
}
