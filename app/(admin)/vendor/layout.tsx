// app/(admin)/vendor/layout.tsx
"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion, AnimatePresence } from "framer-motion";
import {
  Package,
  CalendarDays,
  ShoppingCart,
  Cpu,
  Zap,
  ChevronLeft,
  ChevronRight,
  LayoutDashboard,
  Store,
  ExternalLink,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { getVendorAuthorizedBrands } from "@/app/(admin)/vendor/schedule/actions";

// ─── Nav Items ────────────────────────────────────────────────────────────────

const NAV_ITEMS = [
  {
    href: "/vendor",
    label: "Dashboard",
    icon: LayoutDashboard,
    exact: true,
  },
  {
    href: "/vendor/inventory",
    label: "Inventory & NFC",
    icon: Package,
    exact: false,
  },
  {
    href: "/vendor/schedule",
    label: "Schedule",
    icon: CalendarDays,
    exact: false,
  },
  {
    href: "/vendor/holds",
    label: "Cart Holds",
    icon: ShoppingCart,
    exact: false,
  },
  {
    href: "/vendor/pos",
    label: "POS Terminal",
    icon: Zap,
    exact: false,
  },
  {
    href: "/vendor/installations",
    label: "Installations",
    icon: Cpu,
    exact: false,
  },
];

// ─── Layout ───────────────────────────────────────────────────────────────────

export default function VendorLayout({ children }: { children: React.ReactNode }) {
  const [collapsed, setCollapsed] = useState(false);
  const [activeBrand, setActiveBrand] = useState<{ name: string; handle: string } | null>(null);
  const pathname = usePathname() ?? "/vendor";
  const currentNav =
    NAV_ITEMS.find((item) =>
      item.exact ? pathname === item.href : pathname.startsWith(item.href) && item.href !== "/vendor",
    ) ?? NAV_ITEMS[0];

  useEffect(() => {
    const sb = getSupabaseBrowserClient();
    if (!sb) return;
    let active = true;
    async function loadActiveStudio() {
      try {
        const { data } = await sb!.auth.getSession();
        const token = data?.session?.access_token;
        if (!token || !active) return;
        const result = await getVendorAuthorizedBrands({ authToken: token });
        if (active && result.authorized && result.brands.length > 0) {
          setActiveBrand({
            name: result.brands[0].name,
            handle: result.brands[0].handle,
          });
        }
      } catch {
        // Leave unlinked studio state
      }
    }
    void loadActiveStudio();
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="flex min-h-screen bg-[#1A1A1A] text-[#F9F9F9]">
      {/* Collapsible Sidebar Navigation */}
      <motion.aside
        animate={{ width: collapsed ? 64 : 230 }}
        transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
        className="hidden md:flex flex-shrink-0 flex-col border-r border-white/8 bg-[#141414] overflow-hidden relative z-20"
      >
        {/* Brand Header */}
        <div className="flex items-center justify-between px-3.5 py-4 border-b border-white/8 min-h-[58px]">
          <Link href="/vendor" className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-[#CC5500] to-[#8C3A00] flex-shrink-0 flex items-center justify-center shadow-[0_0_12px_rgba(204,85,0,0.35)]">
              <Zap className="w-4 h-4 text-white" />
            </div>
            <AnimatePresence>
              {!collapsed && (
                <motion.div
                  initial={{ opacity: 0, x: -8 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -8 }}
                  transition={{ duration: 0.15 }}
                  className="flex flex-col truncate"
                >
                  <span className="font-mono text-xs font-bold text-orange-200 tracking-wider">
                    MAKERVERSE
                  </span>
                  <span className="font-mono text-[9px] text-white/65 uppercase tracking-widest">
                    Vendor Admin
                  </span>
                </motion.div>
              )}
            </AnimatePresence>
          </Link>
        </div>

        {/* Navigation items */}
        <nav className="flex-1 py-4 space-y-1 px-2">
          {NAV_ITEMS.map((item) => {
            const isActive = item.exact
              ? pathname === item.href
              : pathname.startsWith(item.href) && item.href !== "/vendor";
            const active = isActive;

            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "flex items-center gap-3 px-3 py-2.5 rounded-lg transition-all duration-150 group relative",
                  active
                    ? "bg-[#CC5500]/15 text-orange-300 border border-[#CC5500]/35 shadow-[0_0_16px_rgba(204,85,0,0.18)]"
                    : "text-white/65 hover:text-white/80 hover:bg-white/5 border border-transparent",
                )}
                title={collapsed ? item.label : undefined}
              >
                {/* Active left indicator bar */}
                {active && (
                  <span className="absolute left-0 top-1.5 bottom-1.5 w-1 bg-[#B84A00] rounded-r shadow-[0_0_8px_rgba(204,85,0,0.8)]" />
                )}
                <item.icon
                  className={cn(
                    "w-4 h-4 flex-shrink-0 transition-colors",
                    active ? "text-[#CC5500]" : "text-white/65 group-hover:text-white/70",
                  )}
                />
                <AnimatePresence>
                  {!collapsed && (
                    <motion.span
                      initial={{ opacity: 0, x: -6 }}
                      animate={{ opacity: 1, x: 0 }}
                      exit={{ opacity: 0, x: -6 }}
                      transition={{ duration: 0.12 }}
                      className="text-xs font-medium tracking-wide whitespace-nowrap"
                    >
                      {item.label}
                    </motion.span>
                  )}
                </AnimatePresence>
              </Link>
            );
          })}
        </nav>

        {/* Active Merchant Studio Card */}
        {!collapsed && (
          <div className="px-3 pb-3">
            <div className="p-2.5 rounded-lg bg-white/3 border border-white/6 flex items-center gap-2.5">
              <div className="w-6 h-6 rounded-md bg-[#CC5500]/15 border border-[#CC5500]/30 flex items-center justify-center flex-shrink-0">
                <Store className="w-3.5 h-3.5 text-[#CC5500]" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-[10px] font-semibold text-white/80 truncate">
                  {activeBrand ? activeBrand.name : "Merchant Studio"}
                </p>
                <p className="text-[9px] font-mono text-white/65 truncate">
                  {activeBrand ? `@${activeBrand.handle}` : "No studio connected"}
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Collapse toggle */}
        <button
          onClick={() => setCollapsed((c) => !c)}
          className="flex items-center justify-center h-10 border-t border-white/8 text-white/65 hover:text-white/80 hover:bg-white/5 transition-colors cursor-pointer"
          title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
        >
          {collapsed ? (
            <ChevronRight className="w-4 h-4" />
          ) : (
            <div className="flex items-center gap-2 font-mono text-[10px]">
              <ChevronLeft className="w-4 h-4" />
              <span>Collapse Sidebar</span>
            </div>
          )}
        </button>
      </motion.aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Clean Merchant Header Bar */}
        <header className="w-full bg-[#121212]/95 backdrop-blur-md border-b border-white/8 px-4 sm:px-6 py-3 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <currentNav.icon className="w-4 h-4 text-[#CC5500] flex-shrink-0" />
            <span className="text-xs font-semibold text-white/90 truncate">
              {currentNav.label}
            </span>
            {activeBrand && (
              <span className="hidden sm:inline-flex items-center px-2 py-0.5 rounded-full bg-white/5 border border-white/10 font-mono text-[10px] text-white/60">
                @{activeBrand.handle}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2.5 flex-shrink-0">
            <Link
              href={activeBrand ? `/${activeBrand.handle}` : "/get-bent"}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 font-mono text-[11px] text-white/75 transition-colors"
            >
              <span>View Storefront</span>
              <ExternalLink className="w-3 h-3 text-[#22D3EE]" />
            </Link>
            <Link
              href="/"
              className="inline-flex items-center px-2.5 py-1 rounded-lg bg-transparent hover:bg-white/5 border border-white/8 font-mono text-[11px] text-white/65 hover:text-white/80 transition-colors"
            >
              Home
            </Link>
          </div>
        </header>

        {/* Mobile Navigation Strip */}
        <nav
          aria-label="Vendor mobile navigation"
          className="md:hidden flex items-center gap-1.5 px-4 py-2 border-b border-white/8 bg-[#141414] overflow-x-auto scrollbar-none"
        >
          {NAV_ITEMS.map((item) => {
            const active = item.exact
              ? pathname === item.href
              : pathname.startsWith(item.href) && item.href !== "/vendor";
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg font-mono text-[11px] whitespace-nowrap shrink-0 border transition-colors",
                  active
                    ? "bg-[#B84A00]/20 text-orange-200 border-[#CC5500]/45"
                    : "text-white/70 border-white/10 bg-white/5 hover:text-white",
                )}
              >
                <item.icon className="w-3.5 h-3.5" />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>

        {/* Page Content Viewport */}
        <main className="flex-1 overflow-auto scrollbar-thin p-4 sm:p-6 lg:p-8">
          <AnimatePresence mode="wait">
            <motion.div
              key={pathname}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.18, ease: "easeOut" }}
              className="max-w-7xl mx-auto"
            >
              {children}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>
    </div>
  );
}
