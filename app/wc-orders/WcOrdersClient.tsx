"use client";

import { useRouter } from "next/navigation";
import PaymentsGlanceTable from "@/components/PaymentsGlanceTable";
import type { GlanceRow } from "@/lib/payments-glance";
import { useEffect, useMemo, useState } from "react";
import { formatMoney, type OrderRow } from "@/lib/wc-orders";
import type { InstallmentSummary } from "@/lib/db";

type Props = {
  orders: OrderRow[];
  total: number;
  totalPages: number;
  page: number;
  perPage: number;
  orderby: "date" | "id" | "total" | "export";
  order: "asc" | "desc";
  month: string;
  customer: string;
  months: { value: string; label: string }[];
  scanned: boolean;
  installments: Record<string, InstallmentSummary>;
  notes?: Record<string, string>;
};

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function shortDate(iso: string | null): string {
  if (!iso) return "—";
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return iso;
  return `${MON[parseInt(m[2], 10) - 1]} ${parseInt(m[3], 10)}, ${m[1]}`;
}

// Installment plan pill. The label alone conveys state, so colour is never the only signal.
const PLAN_STATUS: Record<InstallmentSummary["status"], { label: string; tone: string }> = {
  paid:      { label: "Paid in full", tone: "ok" },
  overdue:   { label: "Overdue",      tone: "bad" },
  due:       { label: "Due now",      tone: "warn" },
  scheduled: { label: "On schedule",  tone: "neutral" },
};

// column key -> the REST orderby value behind it
const SORT_KEY: Record<string, Props["orderby"]> = {
  order: "id",
  date: "date",
  total: "total",
  export: "export",
};

function SortIcon({ active, dir }: { active: boolean; dir: "asc" | "desc" }) {
  return (
    <span className={`wcx-sort ${active ? "is-active" : ""}`} aria-hidden="true">
      <svg width="9" height="12" viewBox="0 0 9 12">
        <path d="M4.5 1 8 5H1z" className={active && dir === "asc" ? "on" : ""} />
        <path d="M4.5 11 1 7h7z" className={active && dir === "desc" ? "on" : ""} />
      </svg>
    </span>
  );
}

const Svg = ({ children, size = 16 }: { children: React.ReactNode; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>
);
const EyeIcon = () => <Svg size={17}><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7-11-7-11-7z" /><circle cx="12" cy="12" r="3" /></Svg>;
const SearchIcon = () => <Svg size={15}><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></Svg>;
const DownloadIcon = () => <Svg size={15}><path d="M12 3v12M7 10l5 5 5-5M5 21h14" /></Svg>;
const CalendarIcon = () => <Svg size={15}><rect x="3" y="4" width="18" height="18" rx="2" /><path d="M16 2v4M8 2v4M3 10h18" /></Svg>;
const ChevL = () => <Svg size={15}><path d="m15 18-6-6 6-6" /></Svg>;
const ChevR = () => <Svg size={15}><path d="m9 18 6-6-6-6" /></Svg>;
const ChevLL = () => <Svg size={15}><path d="m11 17-5-5 5-5M18 17l-5-5 5-5" /></Svg>;
const ChevRR = () => <Svg size={15}><path d="m13 17 5-5-5-5M6 17l5-5-5-5" /></Svg>;

function Pill({ tone, children, title }: { tone: string; children: React.ReactNode; title?: string }) {
  return <span className={`wcx-pill tone-${tone}`} title={title}><i aria-hidden="true" />{children}</span>;
}

// Status column: plan state first (partially paid / paid in full), else the WooCommerce status.
function statusTone(status: string): string {
  if (status === "completed" || status === "processing") return "ok";
  if (status === "failed") return "bad";
  if (status === "on-hold" || status === "partially-paid") return "warn";
  return "neutral";
}

export default function WcOrdersClient(props: Props) {
  const router = useRouter();
  const { orders, total, totalPages, page, orderby, order, month, customer, months, scanned, installments } = props;
  const notes = props.notes || {};

  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [pageInput, setPageInput] = useState(String(page));
  const [customerInput, setCustomerInput] = useState(customer);
  const [monthSel, setMonthSel] = useState(month);
  const [bulkNote, setBulkNote] = useState(false);
  const [preview, setPreview] = useState<number | null>(null);
  const [navigating, setNavigating] = useState(false);

  // A new page of results arrived: drop the loading state.
  useEffect(() => { setNavigating(false); setPageInput(String(page)); }, [orders, page]);

  const allChecked = orders.length > 0 && orders.every((o) => selected.has(o.id));

  // Build a URL preserving current state, overriding with `patch`.
  const buildUrl = (patch: Record<string, string | number | undefined>) => {
    const p = new URLSearchParams();
    const base: Record<string, string | undefined> = {
      page: String(page),
      orderby,
      order,
      month: month || undefined,
      customer: customer || undefined,
    };
    const merged = { ...base, ...Object.fromEntries(Object.entries(patch).map(([k, v]) => [k, v === undefined ? undefined : String(v)])) };
    for (const [k, v] of Object.entries(merged)) {
      if (v !== undefined && v !== "" && !(k === "page" && v === "1")) p.set(k, v);
    }
    const qs = p.toString();
    return qs ? `/wc-orders?${qs}` : "/wc-orders";
  };

  const go = (patch: Record<string, string | number | undefined>) => {
    const url = buildUrl(patch);
    const here = typeof window !== "undefined" ? window.location.pathname + window.location.search : "";
    if (url !== here) setNavigating(true);
    router.push(url);
  };

  const onSort = (col: keyof typeof SORT_KEY) => {
    const key = SORT_KEY[col];
    const nextDir = orderby === key && order === "desc" ? "asc" : orderby === key && order === "asc" ? "desc" : "desc";
    go({ orderby: key, order: nextDir, page: 1 });
  };

  const applyFilters = () => {
    go({ month: monthSel || undefined, customer: customerInput || undefined, page: 1 });
  };

  const toggleAll = () => {
    setSelected(allChecked ? new Set() : new Set(orders.map((o) => o.id)));
  };
  const toggleOne = (id: number) => {
    const next = new Set(selected);
    next.has(id) ? next.delete(id) : next.add(id);
    setSelected(next);
  };

  const gotoPage = (n: number) => {
    const target = Math.min(Math.max(1, n), totalPages);
    go({ page: target });
  };

  const exportHref = useMemo(() => {
    const p = new URLSearchParams();
    if (month) p.set("month", month);
    if (customer) p.set("customer", customer);
    p.set("orderby", orderby);
    p.set("order", order);
    const qs = p.toString();
    return `/api/wc-orders/export${qs ? `?${qs}` : ""}`;
  }, [month, customer, orderby, order]);

  const SortableTh = ({ col, label, align, className }: { col: keyof typeof SORT_KEY; label: string; align?: "right" | "center"; className?: string }) => {
    const key = SORT_KEY[col];
    const active = orderby === key;
    return (
      <th
        className={[className, align === "right" ? "r" : align === "center" ? "c" : ""].filter(Boolean).join(" ")}
        aria-sort={active ? (order === "asc" ? "ascending" : "descending") : "none"}
      >
        <button type="button" className={`wcx-th-sort ${active ? "is-active" : ""}`} onClick={() => onSort(col)}>
          {label}
          <SortIcon active={active} dir={order} />
        </button>
      </th>
    );
  };

  const pager = (
    <div className="wcx-pager" aria-label="Pagination">
      <span className="wcx-count tabular">{total.toLocaleString("en-US")} {total === 1 ? "order" : "orders"}</span>
      <button className="wcx-icon-btn" disabled={page <= 1} onClick={() => gotoPage(1)} aria-label="First page" title="First page"><ChevLL /></button>
      <button className="wcx-icon-btn" disabled={page <= 1} onClick={() => gotoPage(page - 1)} aria-label="Previous page" title="Previous page"><ChevL /></button>
      <span className="wcx-page">
        <input
          className="wcx-page-input tabular"
          value={pageInput}
          inputMode="numeric"
          onChange={(e) => setPageInput(e.target.value.replace(/[^\d]/g, ""))}
          onKeyDown={(e) => { if (e.key === "Enter") gotoPage(parseInt(pageInput || "1", 10)); }}
          onBlur={() => setPageInput(String(page))}
          aria-label="Current page"
        />
        <span className="tabular">of {totalPages.toLocaleString("en-US")}</span>
      </span>
      <button className="wcx-icon-btn" disabled={page >= totalPages} onClick={() => gotoPage(page + 1)} aria-label="Next page" title="Next page"><ChevR /></button>
      <button className="wcx-icon-btn" disabled={page >= totalPages} onClick={() => gotoPage(totalPages)} aria-label="Last page" title="Last page"><ChevRR /></button>
    </div>
  );

  return (
    <div className="wcx">
      {/* ── Filters ── */}
      <div className="wcx-toolbar" role="search">
        <div className="wcx-filters">
          <label className="wcx-field wcx-field-search">
            <span className="wcx-field-icon"><SearchIcon /></span>
            <input
              className="wcx-input"
              placeholder="Search order #, name, or email"
              value={customerInput}
              onChange={(e) => setCustomerInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); applyFilters(); } }}
              aria-label="Search orders by order number, customer name, or email"
            />
          </label>
          <label className="wcx-field">
            <span className="wcx-field-icon"><CalendarIcon /></span>
            <select className="wcx-select has-icon" value={monthSel} onChange={(e) => setMonthSel(e.target.value)} aria-label="Filter by date">
              <option value="">All dates</option>
              {months.map((m) => (
                <option key={m.value} value={m.value}>{m.label}</option>
              ))}
            </select>
          </label>
          <select
            className="wcx-select"
            defaultValue=""
            aria-label="Filter by sales channel"
            title="Sales channel is not exposed by this store's WooCommerce REST API"
          >
            <option value="">All sales channels</option>
          </select>
          <button className="wcx-btn wcx-btn-primary" onClick={applyFilters}>Filter</button>
        </div>
        <a className="wcx-btn wcx-btn-outline" href={exportHref}><DownloadIcon /> Export to CSV</a>
      </div>

      {bulkNote && (
        <div className="wcx-banner" role="status">
          This view is read-only — bulk actions are displayed but not executed. Selected: {selected.size} order(s).
          <button className="wcx-banner-x" onClick={() => setBulkNote(false)} aria-label="Dismiss">×</button>
        </div>
      )}
      {scanned && (
        <div className="wcx-banner" role="status">
          Sorted across the full {total.toLocaleString("en-US")}-order dataset (WooCommerce REST can’t order by this
          column, so every matching order was fetched and sorted server-side).
        </div>
      )}

      {/* ── Table ── */}
      <section className="wcx-card" aria-busy={navigating}>
        <div className="wcx-card-bar">
          <div className="wcx-bulk">
            <select className="wcx-select wcx-select-sm" defaultValue="" aria-label="Bulk actions">
              <option value="">Bulk actions</option>
              <option value="trash">Move to Trash</option>
            </select>
            <button className="wcx-btn wcx-btn-sm" onClick={() => setBulkNote(true)}>Apply</button>
            {selected.size > 0 && <span className="wcx-selected-count tabular">{selected.size} selected</span>}
          </div>
          {pager}
        </div>

        <div className="wcx-scroll">
          <table className="wcx-table">
            <thead>
              <tr>
                <th className="wcx-col-check sticky-1">
                  <input type="checkbox" className="wcx-check" checked={allChecked} onChange={toggleAll} aria-label="Select all" />
                </th>
                <SortableTh col="order" label="Order" className="wcx-col-order sticky-2" />
                <th className="wcx-col-eye"><span className="sr-only">Preview</span></th>
                <SortableTh col="date" label="Date" />
                <th>Courses</th>
                <th>Status</th>
                <SortableTh col="total" label="Total" align="right" />
                <th className="wcx-col-tax">Tax · Shipping · Coupon</th>
                <th className="r">Paid</th>
                <th className="r">Remaining</th>
                <th className="wcx-col-plan">Installments</th>
                <SortableTh col="export" label="Export" align="center" />
                <th>Origin</th>
              </tr>
            </thead>
            <tbody>
              {orders.length === 0 && !navigating && (
                <tr>
                  <td colSpan={13}>
                    <div className="wcx-empty">
                      <strong>No orders found</strong>
                      <span>Try another search term or date.</span>
                    </div>
                  </td>
                </tr>
              )}
              {navigating
                ? Array.from({ length: Math.min(Math.max(orders.length, 6), 12) }).map((_, i) => (
                    <tr key={`sk${i}`} className="wcx-skeleton-row" aria-hidden="true">
                      <td className="wcx-col-check sticky-1"><span className="skeleton" style={{ width: 16, height: 16, display: "block" }} /></td>
                      <td className="wcx-col-order sticky-2"><span className="skeleton" style={{ width: 150, height: 12, display: "block" }} /><span className="skeleton" style={{ width: 60, height: 10, display: "block", marginTop: 7 }} /></td>
                      {Array.from({ length: 11 }).map((__, j) => (
                        <td key={j}><span className="skeleton" style={{ width: [0, 70, 150, 80, 70, 110, 60, 60, 110, 40, 60][j], height: 11, display: "block", marginLeft: [6, 7, 8].includes(j) ? "auto" : 0 }} /></td>
                      ))}
                    </tr>
                  ))
                : orders.map((o) => {
                    const s = installments[o.number];
                    const isSel = selected.has(o.id);
                    const date = o.dateLabel || shortDate(o.dateISO);
                    return (
                      <tr key={o.id} className={isSel ? "is-selected" : undefined}>
                        <td className="wcx-col-check sticky-1">
                          <input type="checkbox" className="wcx-check" checked={isSel} onChange={() => toggleOne(o.id)} aria-label={`Select order ${o.number}`} />
                        </td>
                        <td className="wcx-col-order sticky-2">
                          <a className="wcx-order-link" href={o.href || `/wc-orders/${o.id}`}>
                            <span className="wcx-order-name">{o.customerName || "—"}</span>
                            <span className="wcx-order-num tabular">#{o.number}</span>
                          </a>
                          {notes[o.number] && <div className="cd-note" title={notes[o.number]}>{notes[o.number]}</div>}
                        </td>
                        <td className="wcx-col-eye">
                          {!o.href && (
                            <button className="wcx-eye" onClick={() => setPreview(o.id)} aria-label={`Preview order ${o.number}`} title="Quick preview">
                              <EyeIcon />
                            </button>
                          )}
                        </td>
                        <td className="wcx-date tabular">{date || "—"}</td>
                        <td className="wcx-courses">
                          {o.courses.length ? o.courses.map((c, i) => <div key={i} title={c}>{c}</div>) : <span className="wcx-dash">—</span>}
                        </td>
                        <td>
                          {s && s.remaining > 0.005 ? (
                            <Pill tone="warn">Partially paid</Pill>
                          ) : s?.status === "paid" || o.status === "completed" ? (
                            <Pill tone="ok">Paid in full</Pill>
                          ) : (
                            <Pill tone={statusTone(o.status)}>{o.statusLabel}</Pill>
                          )}
                        </td>
                        <td className="r">
                          <span className="wcx-money tabular">
                            {o.hasRefund ? (
                              <>
                                <del>{formatMoney(o.total)}</del>
                                <ins>{formatMoney(o.net)}</ins>
                              </>
                            ) : (
                              formatMoney(o.total)
                            )}
                          </span>
                        </td>
                        <td className="wcx-col-tax">
                          <div className="wcx-meta">
                            <div className="wcx-meta-line tabular">
                              <span>Tax <b>{formatMoney(o.tax || 0)}</b></span>
                              <span>Ship <b>{formatMoney(o.shipping || 0)}</b></span>
                            </div>
                            <div className="wcx-meta-coupon">
                              {o.coupons?.length
                                ? o.coupons.map((c) => <span key={c} className="wcx-tag" title={`Coupon ${c}`}>{c}</span>)
                                : <span className="wcx-meta-none">No coupon</span>}
                            </div>
                          </div>
                        </td>
                        {(() => {
                          if (!s) {
                            // Single payment: paid in full once the order is completed/processing.
                            const settled = ["completed", "processing"].includes(o.status);
                            if (settled) {
                              return (
                                <>
                                  <td className="r"><span className="wcx-money tabular">{formatMoney(o.net)}</span></td>
                                  <td className="r"><span className="wcx-money tabular is-ok">$0.00</span></td>
                                  <td className="wcx-col-plan"><span className="wcx-plan-single">Single payment</span></td>
                                </>
                              );
                            }
                            return (
                              <>
                                <td className="r"><span className="wcx-dash">—</span></td>
                                <td className="r"><span className="wcx-dash">—</span></td>
                                <td className="wcx-col-plan"><span className="wcx-dash">—</span></td>
                              </>
                            );
                          }
                          // Overdue is not shown on WC Orders — a past-due open payment reads as "Due now".
                          const ps = PLAN_STATUS[s.status === "overdue" ? "due" : s.status];
                          const pct = s.totalCount ? Math.round((s.paidCount / s.totalCount) * 100) : 0;
                          return (
                            <>
                              <td className="r"><span className="wcx-money tabular">{formatMoney(s.paid)}</span></td>
                              <td className="r">
                                <span className={`wcx-money tabular ${s.remaining > 0 ? "" : "is-ok"}`}>
                                  {s.remaining > 0 ? formatMoney(s.remaining) : "$0.00"}
                                </span>
                              </td>
                              <td className="wcx-col-plan">
                                <div className="wcx-plan-top">
                                  <span className="tabular">{s.paidCount} of {s.totalCount} paid</span>
                                  <Pill tone={ps.tone}>{ps.label}</Pill>
                                </div>
                                <div
                                  className={`wcx-progress tone-${ps.tone}`}
                                  role="progressbar"
                                  aria-valuemin={0}
                                  aria-valuemax={s.totalCount}
                                  aria-valuenow={s.paidCount}
                                  aria-label={`${s.paidCount} of ${s.totalCount} installments paid`}
                                >
                                  <span style={{ width: `${pct}%` }} />
                                </div>
                                {s.status !== "paid" && s.nextDueDate && (
                                  <div className="wcx-plan-next">Next payment <b className="tabular">{shortDate(s.nextDueDate)}</b></div>
                                )}
                              </td>
                            </>
                          );
                        })()}
                        <td className="c">
                          {o.exportStatus ? <span className="wcx-tag">{o.exportStatus}</span> : <span className="wcx-dash">—</span>}
                        </td>
                        <td className="wcx-origin">{o.origin}</td>
                      </tr>
                    );
                  })}
            </tbody>
          </table>
        </div>

        <div className="wcx-card-foot">{pager}</div>
      </section>

      {preview !== null && <PreviewModal id={preview} onClose={() => setPreview(null)} />}
    </div>
  );
}

function PreviewModal({ id, onClose }: { id: number; onClose: () => void }) {
  const [data, setData] = useState<any | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    let alive = true;
    fetch(`/api/wc-orders/${id}/preview`)
      .then((r) => r.json())
      .then((d) => { if (alive) (d.error ? setErr(d.error) : setData(d)); })
      .catch((e) => { if (alive) setErr(String(e)); });
    return () => { alive = false; };
  }, [id]);

  return (
    <div className="wcx-modal-backdrop" onClick={onClose}>
      <div className="wcx-modal" role="dialog" aria-modal="true" aria-label="Order preview" onClick={(e) => e.stopPropagation()}>
        <div className="wcx-modal-head">
          <div className="wcx-modal-title">{data ? `Order #${data.number}` : "Order preview"}</div>
          <button className="wcx-modal-close" onClick={onClose} aria-label="Close">×</button>
        </div>
        <div className="wcx-modal-body">
          {err && <div className="wcx-error" style={{ margin: 0 }}>{err}</div>}
          {!err && !data && (
            <div aria-label="Loading" style={{ display: "grid", gap: 10 }}>
              {[70, 90, 55, 80, 100, 100].map((w, i) => <span key={i} className="skeleton" style={{ height: i > 3 ? 34 : 12, width: `${w}%`, display: "block" }} />)}
            </div>
          )}
          {data && (
            <>
              <dl className="wcx-kv">
                <dt>Status</dt><dd>{data.statusLabel}</dd>
                <dt>Date</dt><dd>{data.dateLabel}</dd>
                <dt>Customer</dt><dd>{data.customerName}{data.email ? ` · ${data.email}` : ""}</dd>
                {data.phone && (<><dt>Phone</dt><dd>{data.phone}</dd></>)}
                <dt>Origin</dt><dd>{data.origin}</dd>
                <dt>Payment</dt><dd>{data.paymentMethod || "—"}</dd>
              </dl>
              <table className="wcx-mini-table">
                <thead><tr><th>Item</th><th>Qty</th><th style={{ textAlign: "right" }}>Total</th></tr></thead>
                <tbody>
                  {data.items?.map((it: any, i: number) => (
                    <tr key={i}>
                      <td>{it.name}</td>
                      <td>{it.quantity}</td>
                      <td style={{ textAlign: "right" }}>{it.total}</td>
                    </tr>
                  ))}
                  <tr>
                    <td colSpan={2} style={{ textAlign: "right", fontWeight: 600 }}>Order total</td>
                    <td style={{ textAlign: "right", fontWeight: 600 }}>{data.orderTotal}</td>
                  </tr>
                </tbody>
              </table>
              {data.glance?.length > 0 && (
                <div style={{ marginTop: 14 }}>
                  <div style={{ fontWeight: 600, marginBottom: 6 }}>
                    Payments at a glance · {data.glance.filter((g: GlanceRow) => g.status === "Paid").length} of {data.glance.length} paid
                  </div>
                  <PaymentsGlanceTable rows={data.glance} compact />
                </div>
              )}
              <div style={{ marginTop: 14 }}>
                <a className="wcx-btn wcx-btn-primary" href={`/wc-orders/${id}`}>Open full order →</a>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
