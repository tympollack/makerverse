"use client";

import React from "react";
import { ShieldCheck } from "lucide-react";
import { Modal } from "@digitalcanopy/ui/web";
import type { BrandPassport } from "@/lib/mock/shopData";
import { formatCents } from "@/lib/utils";

export interface LedgerAuditModalProps {
  brand: BrandPassport;
  onClose: () => void;
}

export function LedgerAuditModal({ brand, onClose }: LedgerAuditModalProps) {
  return (
    <Modal
      isOpen={true}
      onClose={onClose}
      size="lg"
      title="Makerverse Ledger Registry"
      subtitle="Verified Foundry Contract"
      icon={
        <div className="w-10 h-10 rounded-xl bg-orange-500/20 border border-orange-500/30 flex items-center justify-center text-orange-400">
          <ShieldCheck className="w-5 h-5" />
        </div>
      }
      closeAriaLabel="Close ledger registry modal"
      testID="ledger-audit-modal"
      className="max-w-2xl rounded-2xl border border-white/15 bg-[#181818] shadow-2xl"
      headerClassName="px-6 py-4 border-b border-white/10 bg-[#1E1E1E]"
      bodyClassName="p-6 space-y-4 font-mono text-xs scrollbar-thin"
      footerClassName="px-6 py-3 border-t border-white/10 bg-[#161616] rounded-b-2xl"
      footer={
        <button
          type="button"
          onClick={onClose}
          className="px-4 py-2 rounded-lg bg-white/10 hover:bg-white/15 text-white text-xs font-mono transition-colors cursor-pointer"
        >
          Close Inspector
        </button>
      }
    >
      <div className="p-4 rounded-xl border border-white/10 bg-black/40 space-y-2">
        <div className="flex justify-between gap-4">
          <span className="text-white/65">Smart Contract Anchor</span>
          <span className="text-cyan-300 truncate">{brand.ledgerAddress}</span>
        </div>
        <div className="flex justify-between gap-4">
          <span className="text-white/65">Registry Verification</span>
          <span className="text-emerald-400">Active · Cryptographically Bound</span>
        </div>
        <div className="flex justify-between gap-4">
          <span className="text-white/65">Secondary Royalty Enforcement</span>
          <span className="text-orange-400">EIP-2981 Standard Enabled</span>
        </div>
        <div className="flex justify-between gap-4">
          <span className="text-white/65">Total On-Chain Royalties Disbursed</span>
          <span className="text-[#F9F9F9] font-bold">
            {formatCents(brand.totalRoyaltiesEarned)}
          </span>
        </div>
      </div>

      <p className="text-white/60 leading-relaxed font-sans text-xs">
        Every physical product manufactured by {brand.name} carries a cryptographic silicon chip or
        optical registration key. When secondary trades occur across the Makerverse ecosystem, the
        creator royalty is atomically enforced and routed directly to this ledger wallet.
      </p>
    </Modal>
  );
}
