"use client";

import { usePathname } from "next/navigation";
import { Bell } from "lucide-react";
import GlobalSearch from "./GlobalSearch";

// Longest matching prefix wins, so /orders/123 gets "Order details".
const titles: [string, string, string][] = [
  ["/wc-orders/",      "Order details",   "Payments, schedule and notes"],
  ["/wc-orders",       "WC Orders",       "Every order, website and WooCommerce"],
  ["/orders/",         "Order details",   "Payments, schedule and notes"],
  ["/orders",          "Orders",          "All orders"],
  ["/collections",     "Collections",     "Who owes what, and when"],
  ["/recent-payments", "Recent Payments", "Live from Stripe"],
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
    weekday: "long", year: "numeric", month: "long", day: "numeric",
  });

  return (
    <header
      className="flex items-center justify-between px-6 py-3.5 border-b shrink-0 bg-white/85 backdrop-blur-md relative z-10"
      style={{ borderColor: "#E2E8F0", boxShadow: "0 1px 0 rgba(15,29,62,0.03), 0 4px 16px -8px rgba(15,29,62,0.10)" }}
    >
      <div>
        <h1 className="text-lg font-semibold tracking-tight text-slate-800">{title}</h1>
        <p className="text-xs text-slate-400 mt-0.5">
          {subtitle ? <><span className="text-slate-500">{subtitle}</span> · </> : null}{today}
        </p>
      </div>

      <div className="flex items-center gap-3">
        {/* Search */}
        <GlobalSearch />

        {/* Notifications */}
        <button className="relative p-2 rounded-lg hover:bg-slate-100 transition-colors">
          <Bell size={17} className="text-slate-500" />
          <span
            className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full"
            style={{ background: "#2E4A97" }}
          />
        </button>

        {/* Avatar */}
        <div
          className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold text-white ring-2 ring-white shadow-md"
          style={{ background: "linear-gradient(135deg, #2E4A97 0%, #0F1D3E 100%)" }}
        >
          AD
        </div>
      </div>
    </header>
  );
}
