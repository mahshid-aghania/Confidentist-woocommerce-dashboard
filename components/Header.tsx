"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Bell } from "lucide-react";
import GlobalSearch from "./GlobalSearch";

// Longest matching prefix wins, so /orders/123 gets "Order details".
const titles: [string, string, string][] = [
  ["/schedule",       "Course Schedule", "All courses, classes and mock exams"],
  ["/wc-orders/",      "Order details",   "Payments, schedule and notes"],
  ["/wc-orders",       "WC Orders",       "Order management · website and WooCommerce"],
  ["/orders/",         "Order details",   "Payments, schedule and notes"],
  ["/orders",          "Orders",          "All orders"],
  ["/collections",     "Collections",     "Who owes what, and when"],
  ["/recent-payments", "Recent Payments", "Live from Stripe"],
  ["/reports",         "Reports",         "Student enrollment summary"],
  ["/campaigns",       "Campaigns",       "Website pop-up & announcement bar"],
  ["/settings",        "Settings",        "Sync and configuration"],
  ["/students",        "Students",        ""],
  ["/courses",         "Courses",         ""],
  ["/analytics",       "Analytics",       ""],
  ["/exam-dates",      "Exam Dates",      ""],
];

export default function Header() {
  const path = usePathname();
  const [, title, subtitle] = titles.find(([p]) => path.startsWith(p)) ?? ["", "Dashboard", ""];
  const today = new Date().toLocaleDateString("en-CA", {
    weekday: "long", year: "numeric", month: "long", day: "numeric", timeZone: "America/Toronto",
  });

  const [initials, setInitials] = useState("AD");
  const [who, setWho] = useState("Admin");
  useEffect(() => {
    const m = document.cookie.match(/(?:^|; )cd_user=([^;]*)/);
    if (!m) return;
    try {
      const name = decodeURIComponent(decodeURIComponent(m[1])) || "Admin";
      setWho(name);
      setInitials(name.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase() || "AD");
    } catch {}
  }, []);

  return (
    <header
      className="flex items-center justify-between gap-4 px-5 lg:px-8 h-[72px] shrink-0 bg-white relative z-10"
      style={{ borderBottom: "1px solid var(--cd-line)" }}
    >
      <div className="min-w-0">
        <h1 className="font-display text-[22px] lg:text-[26px] leading-tight font-bold tracking-[-0.02em] truncate" style={{ color: "var(--cd-ink)" }}>
          {title}
        </h1>
        <p className="text-xs mt-0.5 truncate" style={{ color: "var(--cd-ink-3)" }}>
          {subtitle ? <><span style={{ color: "var(--cd-ink-2)" }}>{subtitle}</span><span className="mx-1.5" aria-hidden="true">·</span></> : null}
          <time>{today}</time>
        </p>
      </div>

      <div className="flex items-center gap-2 lg:gap-3 shrink-0">
        <GlobalSearch />

        <button
          type="button"
          className="w-9 h-9 grid place-items-center rounded-lg transition-colors hover:bg-[var(--cd-hover)]"
          aria-label="Notifications"
          title="Notifications"
        >
          <Bell size={18} strokeWidth={1.75} style={{ color: "var(--cd-ink-2)" }} />
        </button>

        <div
          className="w-9 h-9 rounded-full grid place-items-center text-xs font-semibold"
          style={{
            color: "var(--cd-nav)",
            background: "linear-gradient(145deg, var(--cd-gold-2) 0%, var(--cd-gold) 100%)",
            boxShadow: "0 0 0 2px #fff, 0 0 0 3px var(--cd-line)",
          }}
          title={`Signed in as ${who}`}
          aria-label={`Signed in as ${who}`}
        >
          {initials}
        </div>
      </div>
    </header>
  );
}
