"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Search, Loader2, StickyNote } from "lucide-react";

type Hit = {
  orderNumber: string; name: string; email: string; phone: string; course: string; status: string;
  date: string; total: number; remaining: number | null; note: string | null;
  source: "WooCommerce" | "Website"; href: string; matched: string;
};

const money = (n: number) => "$" + n.toLocaleString("en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const shortDate = (d: string) => {
  const m = d.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${MONTHS[+m[2] - 1]} ${+m[3]}, ${m[1]}` : d;
};

// Header search: type an order #, name, email, phone, course or a word from a note.
// Results appear as you type; ↑/↓ to move, Enter to open, Esc to close, "/" to focus.
export default function GlobalSearch() {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [active, setActive] = useState(0);
  const [error, setError] = useState("");
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const seq = useRef(0);

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) { setHits([]); setLoading(false); setError(""); return; }
    const id = ++seq.current;
    setLoading(true);
    const t = setTimeout(async () => {
      try {
        const ctl = new AbortController();
        const timer = setTimeout(() => ctl.abort(), 20000);
        const r = await fetch(`/api/search?q=${encodeURIComponent(term)}`, {
          credentials: "same-origin",
          headers: { "x-dashboard-fetch": "1" },
          signal: ctl.signal,
        });
        clearTimeout(timer);
        if (id !== seq.current) return; // a newer search is running
        if (r.status === 401) {
          setHits([]);
          setError("Your login has expired — reload the page (⌘R) and sign in again.");
          return;
        }
        const d = await r.json().catch(() => null);
        if (!r.ok || !d) {
          setHits([]);
          setError(`Search failed (server error ${r.status}${d?.error ? ": " + d.error : ""}).`);
          return;
        }
        setHits(d.hits || []);
        setError("");
        setActive(0);
      } catch (e: any) {
        if (id === seq.current) setError(e?.name === "AbortError" ? "Search took too long — try again." : "Search failed — check your connection.");
      } finally {
        if (id === seq.current) setLoading(false);
      }
    }, 220);
    return () => clearTimeout(t);
  }, [q]);

  useEffect(() => {
    const click = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (e.key === "/" && !["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName) && !el.isContentEditable) {
        e.preventDefault();
        input.current?.focus();
      }
    };
    document.addEventListener("mousedown", click);
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("mousedown", click); document.removeEventListener("keydown", key); };
  }, []);

  const go = (h?: Hit) => {
    setOpen(false);
    if (h) router.push(h.href);
    else if (q.trim()) router.push(`/wc-orders?customer=${encodeURIComponent(q.trim())}`);
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setOpen(true); setActive((a) => Math.min(a + 1, hits.length)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
    else if (e.key === "Enter") { e.preventDefault(); go(active < hits.length ? hits[active] : undefined); }
    else if (e.key === "Escape") { setOpen(false); input.current?.blur(); }
  };

  const show = open && q.trim().length >= 2;

  return (
    <div ref={box} className="relative">
      <div
        className="flex items-center gap-2 px-3 py-2 rounded-lg text-sm w-64 sm:w-80 focus-within:ring-2"
        style={{ background: "#F1F5F9", color: "#64748B", ["--tw-ring-color" as any]: "#93C5FD" }}
      >
        {loading ? <Loader2 size={14} className="animate-spin" /> : <Search size={14} />}
        <input
          ref={input}
          value={q}
          onChange={(e) => { setQ(e.target.value); setOpen(true); }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKey}
          placeholder="Search order #, name, email, phone…"
          aria-label="Search orders"
          className="flex-1 bg-transparent outline-none text-xs text-slate-800 placeholder:text-slate-400"
        />
        {!q && <kbd className="hidden sm:inline text-[10px] px-1.5 rounded border border-slate-300 text-slate-400">/</kbd>}
      </div>

      {show && (
        <div
          className="absolute right-0 mt-2 w-[34rem] max-w-[90vw] bg-white rounded-xl shadow-xl overflow-hidden z-50"
          style={{ border: "1px solid #E2E8F0" }}
          role="listbox"
        >
          {error && <p className="px-4 py-3 text-sm text-red-600">{error}</p>}
          {!error && !loading && hits.length === 0 && (
            <p className="px-4 py-3 text-sm text-slate-500">No orders match “{q.trim()}”.</p>
          )}
          <ul className="max-h-[70vh] overflow-y-auto">
            {hits.map((h, i) => (
              <li key={h.source + h.orderNumber + i}>
                <button
                  type="button"
                  onMouseEnter={() => setActive(i)}
                  onClick={() => go(h)}
                  className="w-full text-left px-4 py-3 flex gap-3 items-start"
                  style={{ background: i === active ? "#F4F4F5" : undefined, borderTop: i ? "1px solid #F1F5F9" : undefined }}
                  role="option"
                  aria-selected={i === active}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-semibold" style={{ color: "#18181B" }}>#{h.orderNumber}</span>
                      <span className="text-sm font-medium text-slate-800 truncate">{h.name || "—"}</span>
                      <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded" style={{ background: h.source === "Website" ? "#EEF2FF" : "#F1F5F9", color: h.source === "Website" ? "#4338CA" : "#475569" }}>
                        {h.source}
                      </span>
                      <span className="text-[10px] text-slate-400">matched {h.matched}</span>
                    </div>
                    <p className="text-xs text-slate-500 truncate mt-0.5">
                      {[h.email, h.phone].filter(Boolean).join(" · ") || "—"}
                    </p>
                    <p className="text-xs text-slate-600 truncate mt-0.5">{h.course || "—"}</p>
                    {h.note && (
                      <p className="text-xs mt-1 px-2 py-0.5 rounded inline-flex items-center gap-1 max-w-full" style={{ background: "#FEF9C3", color: "#854D0E" }}>
                        <StickyNote size={11} className="shrink-0" /> <span className="truncate">{h.note}</span>
                      </p>
                    )}
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-sm font-semibold text-slate-800">{money(h.total)}</p>
                    {h.remaining !== null && (
                      <p className="text-xs" style={{ color: h.remaining > 0 ? "#B45309" : "#067647" }}>
                        {h.remaining > 0 ? `${money(h.remaining)} left` : "paid in full"}
                      </p>
                    )}
                    <p className="text-[11px] text-slate-400 mt-0.5">{shortDate(h.date)} · {h.status}</p>
                  </div>
                </button>
              </li>
            ))}
          </ul>
          {hits.length > 0 && (
            <button
              type="button"
              onClick={() => go()}
              className="w-full text-left px-4 py-2.5 text-xs font-medium"
              style={{ borderTop: "1px solid #E2E8F0", color: "#18181B", background: active === hits.length ? "#F4F4F5" : "#F8FAFC" }}
            >
              See all matches in WC Orders →
            </button>
          )}
        </div>
      )}
    </div>
  );
}
