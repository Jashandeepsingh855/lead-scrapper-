"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutGrid,
  MessageCircle,
  PhoneCall,
  Settings,
} from "lucide-react";

const NAV_ITEMS = [
  { href: "/", label: "Overview", shortLabel: "Overview", icon: LayoutGrid },
  {
    href: "/whatsapp",
    label: "WhatsApp Outreach",
    shortLabel: "WhatsApp",
    icon: MessageCircle,
  },
  {
    href: "/call",
    label: "Cold Calling",
    shortLabel: "Calling",
    icon: PhoneCall,
  },
  { href: "/settings", label: "Settings", shortLabel: "Settings", icon: Settings },
] as const;

function isRouteActive(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  if (href === "/whatsapp") {
    return pathname === "/whatsapp" || pathname.startsWith("/whatsapp/") || pathname === "/scrape";
  }
  return pathname === href || pathname.startsWith(`${href}/`);
}

interface AppShellProps {
  children: React.ReactNode;
  headerRight?: React.ReactNode;
  userEmail?: string;
}

export default function AppShell({ children, headerRight, userEmail }: AppShellProps) {
  const pathname = usePathname() || "/";

  return (
    <div className="min-h-screen w-full overflow-x-hidden bg-[#F5F5F7] text-[#1D1D1F]">
      <div className="flex min-h-screen w-full flex-col lg:flex-row">
        {/* Desktop Sidebar (4 Primary Items Only) */}
        <aside className="hidden lg:sticky lg:top-0 lg:flex lg:h-screen lg:w-64 lg:shrink-0 lg:flex-col lg:justify-between lg:border-r lg:border-[#D2D2D7]/55 lg:bg-white/80 lg:px-5 lg:py-7 lg:backdrop-blur-xl">
          <div>
            <Link href="/" prefetch={true} className="mb-8 flex items-center gap-2.5 px-2.5">
              <span
                aria-hidden="true"
                className="flex h-7 w-7 items-center justify-center rounded-full bg-[#1D1D1F]"
              >
                <span className="h-2.5 w-2.5 rounded-full bg-white" />
              </span>
              <span className="text-[17px] font-semibold tracking-[-0.02em] text-[#1D1D1F]">
                LeadFlow
              </span>
            </Link>

            <nav aria-label="Primary navigation" className="flex flex-col gap-1">
              {NAV_ITEMS.map((item) => {
                const active = isRouteActive(pathname, item.href);
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    prefetch={true}
                    className={`flex items-center gap-3 rounded-2xl px-3.5 py-2.5 text-[14px] transition ${
                      active
                        ? "bg-[#1D1D1F] font-semibold text-white shadow-sm"
                        : "font-medium text-[#424245] hover:bg-[#F5F5F7] hover:text-[#1D1D1F]"
                    }`}
                  >
                    <Icon className="h-[18px] w-[18px] shrink-0" strokeWidth={active ? 2.1 : 1.75} />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </nav>
          </div>

          <div className="px-2.5">
            <Link
              href="/settings"
              prefetch={true}
              className="block rounded-2xl bg-[#F5F5F7] px-3.5 py-3 transition hover:bg-[#E8E8ED]"
            >
              <p className="truncate text-[12px] font-semibold text-[#1D1D1F]">
                {userEmail || "LeadFlow Workspace"}
              </p>
              <p className="mt-0.5 text-[11px] text-[#6E6E73]">Account, Keys &amp; Sync</p>
            </Link>
          </div>
        </aside>

        {/* Mobile Sticky Top Header */}
        <header className="sticky top-0 z-30 flex items-center justify-between border-b border-[#D2D2D7]/55 bg-white/85 px-4 pb-3 pt-[max(12px,env(safe-area-inset-top))] backdrop-blur-xl lg:hidden">
          <Link href="/" prefetch={true} className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className="flex h-6 w-6 items-center justify-center rounded-full bg-[#1D1D1F]"
            >
              <span className="h-2 w-2 rounded-full bg-white" />
            </span>
            <span className="text-[16px] font-semibold tracking-[-0.02em] text-[#1D1D1F]">
              LeadFlow
            </span>
          </Link>
          {headerRight}
        </header>

        {/* Main Content */}
        <main className="mx-auto flex w-full max-w-6xl min-w-0 flex-1 flex-col px-4 pb-28 pt-5 sm:px-6 sm:pt-8 lg:px-10 lg:pb-12 lg:pt-10">
          {children}
        </main>

        {/* Mobile Bottom Tab Navigation (4 Primary Items Only) */}
        <nav
          aria-label="Mobile navigation"
          className="fixed inset-x-0 bottom-0 z-40 border-t border-[#D2D2D7]/65 bg-white/90 px-2 pb-[max(8px,env(safe-area-inset-bottom))] pt-1.5 backdrop-blur-xl lg:hidden"
        >
          <div className="mx-auto grid max-w-md grid-cols-4 gap-1">
            {NAV_ITEMS.map((item) => {
              const active = isRouteActive(pathname, item.href);
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  prefetch={true}
                  className={`flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-2xl px-1 py-1 text-[10px] transition ${
                    active
                      ? "font-semibold text-[#0071E3]"
                      : "font-medium text-[#6E6E73]"
                  }`}
                >
                  <Icon className="h-5 w-5" strokeWidth={active ? 2.2 : 1.75} />
                  <span className="truncate">{item.shortLabel}</span>
                </Link>
              );
            })}
          </div>
        </nav>
      </div>
    </div>
  );
}
