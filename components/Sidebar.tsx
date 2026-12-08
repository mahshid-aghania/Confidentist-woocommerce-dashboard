"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Store,
  Settings, GraduationCap, LogOut, Wallet, Zap,
} from "lucide-react";
const nav = [
  { label: "WC Orders",   href: "/wc-orders",    icon: Store },
  { label: "Collections", href: "/collections",  icon: Wallet },
  { label: "Recent Payments", href: "/recent-payments", icon: Zap },
  { label: "Settings",    href: "/settings",     icon: Settings },
];

export default function Sidebar({ overdueCount = 0 }: { overdueCount?: number }) {
  const path = usePathname();

  return (
    <aside
      className="flex flex-col w-60 shrink-0 h-screen overflow-y-auto relative"
      style={{ background: "radial-gradient(120% 60% at 0% 0%, #243A7A 0%, rgba(36,58,122,0) 60%), linear-gradient(180deg, #13244C 0%, #0B1730 100%)" }}
    >
      {/* Logo */}
      <div className="px-6 py-5 border-b" style={{ borderColor: "rgba(255,255,255,0.08)" }}>
        <div className="flex items-center gap-3">
          <div
            className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
            style={{ background: "linear-gradient(135deg, #4C6EC4 0%, #2E4A97 55%, #1B2E5E 100%)", boxShadow: "0 6px 18px -4px rgba(76,110,196,0.65), inset 0 1px 0 rgba(255,255,255,0.25)" }}
          >
            <GraduationCap size={18} className="text-white" />
          </div>
          <div>
            <p className="text-white font-semibold text-sm leading-tight tracking-tight">ConfiDentist</p>
            <p className="text-xs" style={{ color: "#7A96D8" }}>Admin Portal</p>
          </div>
        </div>
      </div>

      {/* Nav */}
      <nav className="flex-1 px-3 py-4 space-y-0.5">
        <p className="text-xs font-semibold uppercase tracking-widest px-3 mb-3" style={{ color: "#4C6EC4", opacity: 0.7 }}>
          Main Menu
        </p>
        {nav.map(({ label, href, icon: Icon }) => {
          const active = href === "/" ? path === "/" : path.startsWith(href);
          // The overdue count used to live on the Accountant tab; it now rides on
          // WC Orders, where the overdue students are surfaced.
          const showBadge = href === "/wc-orders" && overdueCount > 0;
          return (
            <Link
              key={href}
              href={href}
              className={`group relative flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all duration-150 ${active ? "" : "hover:bg-white/5 hover:text-white"}`}
              style={{
                background:  active ? "linear-gradient(90deg, rgba(76,110,196,0.35) 0%, rgba(76,110,196,0.08) 100%)" : undefined,
                boxShadow:   active ? "inset 0 0 0 1px rgba(122,150,216,0.18)" : undefined,
                color:       active ? "#FFFFFF"  : showBadge ? "#FCA5A5" : "#94A3B8",
              }}
            >
              {active && (
                <span className="absolute -left-3 top-1/2 -translate-y-1/2 h-6 w-1 rounded-r-full" style={{ background: "#7AB8FF", boxShadow: "0 0 10px #4C9BE8" }} />
              )}
              <Icon size={17} className={active ? "" : "transition-transform group-hover:scale-110"} />
              {label}
              {showBadge && !active && (
                <span
                  className="ml-auto text-xs font-bold px-1.5 py-0.5 rounded-full min-w-[20px] text-center"
                  style={{ background: "#DC2626", color: "#fff" }}
                  title={`${overdueCount} order${overdueCount === 1 ? "" : "s"} with an overdue installment`}
                >
                  {overdueCount}
                </span>
              )}

            </Link>
          );
        })}
      </nav>

      {/* Bottom */}
      <div className="px-3 py-4 border-t" style={{ borderColor: "rgba(255,255,255,0.08)" }}>
        <div className="flex items-center gap-3 px-3 py-2.5 mb-1">
          <div
            className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold text-white shrink-0 ring-2"
            style={{ background: "linear-gradient(135deg, #4C6EC4 0%, #1B2E5E 100%)", ["--tw-ring-color" as string]: "rgba(122,150,216,0.35)" }}
          >
            AD
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-white text-xs font-medium truncate">Admin</p>
            <p className="text-xs truncate" style={{ color: "#475569" }}>admin@confidentist.ca</p>
          </div>
        </div>
        <button
          className="flex items-center gap-3 px-3 py-2 rounded-lg text-sm w-full transition-colors"
          style={{ color: "#64748B" }}
        >
          <LogOut size={15} />
          Sign Out
        </button>
      </div>
    </aside>
  );
}
