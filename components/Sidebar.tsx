"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { CalendarDays, Store, Settings, GraduationCap, LogOut, Wallet, Zap, FileBarChart, Megaphone } from "lucide-react";
import s from "./Sidebar.module.css";

const nav = [
  { label: "Course Schedule", href: "/schedule",        icon: CalendarDays },
  { label: "WC Orders",       href: "/wc-orders",       icon: Store },
  { label: "Collections",     href: "/collections",     icon: Wallet },
  { label: "Recent Payments", href: "/recent-payments", icon: Zap },
  { label: "Reports",         href: "/reports",         icon: FileBarChart },
  { label: "Campaigns",       href: "/campaigns",       icon: Megaphone },
  { label: "Settings",        href: "/settings",        icon: Settings },
];

// Obsidian navigation rail. Full width (240px) on desktop; on narrower screens it
// collapses to an icon rail (labels stay available to screen readers and as tooltips).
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
    <aside className={s.rail} aria-label="Main navigation">
      {/* Brand */}
      <div className={s.brand}>
        <div className={s.mark} aria-hidden="true">
          <GraduationCap size={18} strokeWidth={1.75} />
        </div>
        <div className={s.brandText}>
          <p className={s.brandName}>ConfiDentist</p>
          <p className={s.brandSub}>Admin Portal</p>
        </div>
      </div>

      {/* Navigation */}
      <nav className={s.nav}>
        <p className={s.section}>Workspace</p>
        {nav.map(({ label, href, icon: Icon }) => {
          const active = href === "/" ? path === "/" : path.startsWith(href);
          // The overdue count rides on WC Orders, where overdue students are surfaced.
          const showBadge = href === "/wc-orders" && overdueCount > 0;
          return (
            <Link
              key={href}
              href={href}
              className={`${s.item} ${active ? s.active : ""}`}
              aria-current={active ? "page" : undefined}
              title={label}
            >
              <Icon size={18} strokeWidth={1.75} className={s.icon} aria-hidden="true" />
              <span className={s.label}>{label}</span>
              {showBadge && (
                <span
                  className={s.badge}
                  title={`${overdueCount} order${overdueCount === 1 ? "" : "s"} with an overdue installment`}
                  aria-label={`${overdueCount} overdue`}
                >
                  {overdueCount}
                </span>
              )}
            </Link>
          );
        })}
      </nav>

      {/* Account */}
      <div className={s.account}>
        <div className={s.user}>
          <div className={s.avatar} aria-hidden="true">{initials}</div>
          <div className={s.userText}>
            <p className={s.userName}>{who}</p>
            <p className={s.userRole}>Signed in</p>
          </div>
        </div>
        <button onClick={signOut} className={s.item} title="Sign out">
          <LogOut size={17} strokeWidth={1.75} className={s.icon} aria-hidden="true" />
          <span className={s.label}>Sign out</span>
        </button>
      </div>
    </aside>
  );
}
