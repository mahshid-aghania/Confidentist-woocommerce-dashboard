// "Payments at a glance" table. Plain markup, no hooks: renders on the server pages and
// inside the client-side order preview popup alike.
import type { GlanceRow } from "@/lib/payments-glance";
import { fmtDay } from "@/lib/payments-glance";
import CopyLinkButton from "./CopyLinkButton";

const INK = "#18181B";
const SLATE = "#475467";
const LINE = "#EAECF0";

const CHIP: Record<GlanceRow["status"], { bg: string; color: string }> = {
  Paid: { bg: "#ECFDF3", color: "#067647" },
  Due: { bg: "#F4F4F5", color: "#18181B" },
  Upcoming: { bg: "#F2F4F7", color: "#475467" },
  Failed: { bg: "#FEE4E2", color: "#B42318" },
  Cancelled: { bg: "#F2F4F7", color: "#475467" },
  Refunded: { bg: "#F4F3FF", color: "#5925DC" },
};

const money = (n: number) => "$" + n.toLocaleString("en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default function PaymentsGlanceTable({ rows, compact = false }: { rows: GlanceRow[]; compact?: boolean }) {
  const px = compact ? "8px" : "20px";
  const py = compact ? "8px" : "14px";
  const fs = compact ? 13 : 14;
  return (
    <div style={{ overflowX: "auto" }}>
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: fs }}>
        <thead>
          <tr style={{ background: "#F9FAFB" }}>
            {["Payment", rows.some((r) => r.label === "Full payment") && rows.length === 1 ? "Ordered" : "Due", "Paid (Toronto time)", "Amount", "Status", "Link"].map((h) => (
              <th key={h} style={{ textAlign: h === "Amount" ? "right" : "left", fontWeight: 600, color: SLATE, padding: `${compact ? 6 : 12}px ${px}`, whiteSpace: "nowrap" }}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const tone = r.tone === "late" ? "#B42318" : r.tone === "early" ? "#067647" : SLATE;
            const chip = CHIP[r.status];
            return (
              <tr key={r.sequence} style={{ borderTop: `1px solid ${LINE}` }}>
                <td style={{ padding: `${py} ${px}`, color: INK, fontWeight: 500, whiteSpace: "nowrap" }}>{r.label}</td>
                <td style={{ padding: `${py} ${px}`, color: SLATE, whiteSpace: "nowrap" }}>{fmtDay(r.due)}</td>
                <td style={{ padding: `${py} ${px}`, color: INK }}>
                  {r.paidText ? (
                    <>
                      <span>{r.paidText}</span>
                      {r.note && <span style={{ display: "block", fontSize: fs - 1.5, color: tone }}>{r.note}</span>}
                      {r.card && <span style={{ display: "block", fontSize: fs - 2, color: SLATE }}>{r.card}</span>}
                    </>
                  ) : (
                    <span style={{ color: SLATE }}>—</span>
                  )}
                </td>
                <td style={{ padding: `${py} ${px}`, color: INK, fontWeight: 500, textAlign: "right", whiteSpace: "nowrap" }}>{money(r.amount)}</td>
                <td style={{ padding: `${py} ${px}` }}>
                  <span style={{ background: chip.bg, color: chip.color, padding: "3px 9px", borderRadius: 999, fontSize: 12.5, fontWeight: 600, whiteSpace: "nowrap" }}>{r.status}</span>
                </td>
                <td style={{ padding: `${py} ${px}`, whiteSpace: "nowrap" }}>
                  {r.linkUrl ? (
                    <span style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
                      <a href={r.linkUrl} target="_blank" rel="noreferrer" title={r.linkUrl}
                        style={{ background: "#18181B", color: "#fff", borderRadius: 8, padding: "4px 10px", fontSize: 12.5, fontWeight: 600, textDecoration: "none" }}>
                        Payment link ↗
                      </a>
                      <CopyLinkButton url={r.linkUrl} />
                    </span>
                  ) : r.receiptUrl ? (
                    <a href={r.receiptUrl} target="_blank" rel="noreferrer" style={{ color: INK, fontSize: 12.5, fontWeight: 600, textDecoration: "underline" }}>
                      Receipt ↗
                    </a>
                  ) : (
                    <span style={{ color: SLATE }}>—</span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
