// components/ui/MakerverseFooter.tsx
import {
  SiteFooter,
  DEFAULT_ECOSYSTEM_LINKS,
  DEFAULT_LEGAL_LINKS,
} from "@digitalcanopy/ui/web";

export function MakerverseFooter() {
  return (
    <SiteFooter
      currentOrigin="https://makerverse.sunshade.icu"
      variant="dark"
      brandMark={
        <span className="inline-flex items-center gap-2 font-mono text-base font-bold tracking-widest text-[#F9F9F9]">
          <span
            className="h-2.5 w-2.5 rounded-full bg-[#B84A00] shadow-[0_0_10px_#CC5500]"
            aria-hidden="true"
          />
          <span>MAKERVERSE</span>
        </span>
      }
      tagline="Creator-first phygital craft commerce — tap-to-verify NFC passports, timed drops, and automated royalties."
      ecosystemLinks={[
        { label: "Flagship Drop (/get-bent)", href: "/get-bent" },
        { label: "Vendor Studio", href: "/vendor" },
        ...DEFAULT_ECOSYSTEM_LINKS,
      ]}
      legalLinks={DEFAULT_LEGAL_LINKS}
      theme={{
        accentColor: "#CC5500",
        surfaceColor: "#111111",
        textColor: "#F9F9F9",
        mutedColor: "#d4d4d4",
        secondaryMutedColor: "#a3a3a3",
        linkColor: "#d4d4d4",
        linkHoverColor: "#ffffff",
        activeLinkColor: "#ffffff",
        dividerColor: "rgba(255, 255, 255, 0.10)",
      }}
      disclosureNote="A SunShade Systems property · NFC-provenance tracked maker commerce."
    />
  );
}
