"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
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
  // Who is signed in (display cookie set by /api/auth/login).
  const [who, setWho] = useState("Admin");
  useEffect(() => {
    const m = document.cookie.match(/(?:^|; )cd_user=([^;]*)/);
    if (m) { try { setWho(decodeURIComponent(decodeURIComponent(m[1])) || "Admin"); } catch {} }
  }, []);
  const initials = who.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase() || "AD";
  async function signOut() {
    try { await fetch("/api/auth/logout", { method: "POST" }); } catch {}
    window.location.assign("/login");
  }

  return (
    <aside
      className="flex flex-col w-60 shrink-0 h-screen overflow-y-auto relative"
      style={{ background: "linear-gradient(180deg, #111113 0%, #09090B 100%)", borderRight: "1px solid rgba(255,255,255,0.06)" }}
    >
      {/* Logo */}
      <div className="px-6 py-5 border-b" style={{ borderColor: "rgba(255,255,255,0.08)" }}>
        <div className="flex items-center gap-3">
          <div
            className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
            style={{ background: "#FAFAFA", boxShadow: "0 6px 18px -6px rgba(255,255,255,0.25)" }}
          >
            <GraduationCap size={18} style={{ color: "#09090B" }} />
          </div>
          <div>
            <p className="text-white font-semibold text-sm leading-tight tracking-tight">ConfiDentist</p>
            <p className="text-xs" style={{ color: "#A1A1AA" }}>Admin Portal</p>
          </div>
        </div>
      </div>

      {/* Nav */}
      <nav className="flex-1 px-3 py-4 space-y-0.5">
        <p className="text-xs font-semibold uppercase tracking-widest px-3 mb-3" style={{ color: "#71717A" }}>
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
                background:  active ? "rgba(255,255,255,0.08)" : undefined,
                boxShadow:   active ? "inset 0 0 0 1px rgba(255,255,255,0.10)" : undefined,
                color:       active ? "#FFFFFF"  : showBadge ? "#FCA5A5" : "#A1A1AA",
              }}
            >
              {active && (
                <span className="absolute -left-3 top-1/2 -translate-y-1/2 h-6 w-1 rounded-r-full" style={{ background: "#FFFFFF", boxShadow: "0 0 10px rgba(255,255,255,0.45)" }} />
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
            style={{ background: "#27272A", ["--tw-ring-color" as string]: "rgba(255,255,255,0.12)" }}
          >
            {initials}
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-white text-xs font-medium truncate">{who}</p>
            <p className="text-xs truncate" style={{ color: "#A1A1AA" }}>Signed in</p>
          </div>
        </div>
        <button
          onClick={signOut}
          className="flex items-center gap-3 px-3 py-2 rounded-lg text-sm w-full transition-colors hover:bg-white/5 hover:text-white"
          style={{ color: "#A1A1AA" }}
        >
          <LogOut size={15} />
          Sign Out
        </button>
      </div>
    </aside>
  );
}
