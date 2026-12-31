import { NextRequest, NextResponse } from "next/server";
import { supaSelect, supaUpdate, supaInsert } from "@/lib/supa";
import { correctionFor } from "@/lib/order-corrections";
import { isPostponedOrder, isHiddenOrder, mergedInto } from "@/lib/merged-orders";
import { planReminders, torontoToday, addDays, BEFORE_DAYS, type ReminderRow, type PlannedReminder } from "@/lib/reminders/plan";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// GET /api/cron/payment-reminders          (Vercel Cron, every day — vercel.json)
// GET /api/cron/payment-reminders?dry=1    (lists what would be sent, sends nothing)
//
// Emails each student with an unpaid installment:
//   - up to 3 days before the due date ("before"), and
//   - on the due date ("due"),
// with the payment's Stripe link. Each reminder is recorded on the installment
// (raw.reminders) and as an order note, so it is sent once only.
// From noreply@, reply-to info@, CC mahshid@, admin@, shirin@ (never shiva@, never info@).
//
// Auth: when CRON_SECRET is set (Vercel sends it as a Bearer token), it is required.
// Without it the route still can't send anything twice: it only sends today's reminders
// that haven't gone out yet, and it returns no personal details.

const CC = ["mahshid@confidentist.ca", "admin@confidentist.ca", "shirin@confidentist.ca"];
const REPLY_TO = "info@confidentist.ca";
const TEST_ORDERS = new Set(["58309"]);

const money = (n: number) => "$" + n.toLocaleString("en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
function longDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  const MON = ["January","February","March","April","May","June","July","August","September","October","November","December"];
  return `${MON[m - 1]} ${d}, ${y}`;
}
function emailKey(): string | null {
  return process.env.RESEND_API_KEY || process.env.RESEND_KEY || process.env.confi || null;
}

type Full = ReminderRow & { label: string; course: string; name: string; orderId: string; raw: any; updatedAt: string | null };

function message(r: Full, p: PlannedReminder) {
  const due = longDate(r.dueDate!);
  const when = p.kind === "due" ? "today" : p.daysLeft === 1 ? `tomorrow, ${due}` : `on ${due}`;
  const subject = p.kind === "due"
    ? `Your ConfiDentist payment is due today (Order #${r.orderNumber})`
    : `Reminder: your ConfiDentist payment is due ${p.daysLeft === 1 ? "tomorrow" : `on ${due}`} (Order #${r.orderNumber})`;
  const first = r.name.split(" ")[0] || "there";
  const text =
`Hello ${first},

This is a friendly reminder that your next payment for ${r.course} is due ${when}.

Payment: ${r.label}
Amount: ${money(r.amount)} CAD
Due date: ${due}

Pay securely here:
${r.linkUrl}

If you have already made this payment, please ignore this email. If you have any questions, just reply to this email.

Thank you,
ConfiDentist Team`;
  const html =
`<div style="font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;font-size:15px;color:#202B3A;line-height:1.6">
<p>Hello ${esc(first)},</p>
<p>This is a friendly reminder that your next payment for <strong>${esc(r.course)}</strong> is due <strong>${esc(when)}</strong>.</p>
<table style="border-collapse:collapse;margin:14px 0">
<tr><td style="padding:2px 14px 2px 0;color:#475467">Payment</td><td style="padding:2px 0;font-weight:600">${esc(r.label)}</td></tr>
<tr><td style="padding:2px 14px 2px 0;color:#475467">Amount</td><td style="padding:2px 0;font-weight:600">${money(r.amount)} CAD</td></tr>
<tr><td style="padding:2px 14px 2px 0;color:#475467">Due date</td><td style="padding:2px 0;font-weight:600">${esc(due)}</td></tr>
</table>
<p><a href="${esc(r.linkUrl!)}" style="display:inline-block;background:#18181B;color:#fff;text-decoration:none;font-weight:600;padding:11px 20px;border-radius:8px">Pay securely</a></p>
<p style="color:#475467;font-size:13px">If the button doesn't work, copy this link into your browser:<br>${esc(r.linkUrl!)}</p>
<p style="color:#475467;font-size:13px">If you have already made this payment, please ignore this email. Questions? Just reply to this email.</p>
<p>Thank you,<br>ConfiDentist Team</p>
</div>`;
  return { subject, text, html };
}

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (secret && req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const dry = req.nextUrl.searchParams.get("dry") === "1";
  const today = torontoToday();

  const rows: any[] = await supaSelect("order_installments", {
    select: "id,sequence,kind,label,amount,due_date,status,stripe_payment_link_url,raw,updated_at," +
      "orders(id,order_number,status,order_line_items(name),customers(first_name,last_name,email))",
    status: "in.(pending,failed)",
    and: `(due_date.gte.${today},due_date.lte.${addDays(today, BEFORE_DAYS)})`,
    order: "due_date.asc",
    limit: "1000",
  });

  const full: Full[] = (rows || []).map((i) => {
    const o = i.orders || {};
    const c = o.customers || {};
    const n = String(o.order_number || "");
    const seq = Number(i.sequence);
    const fixed = correctionFor(n)?.dueAmounts?.[seq];
    return {
      id: String(i.id), sequence: seq, amount: fixed ?? (Number(i.amount) || 0),
      dueDate: i.due_date ? String(i.due_date).slice(0, 10) : null, status: String(i.status || ""),
      linkUrl: i.stripe_payment_link_url || null, orderNumber: n, orderStatus: String(o.status || ""),
      email: String(c.email || "").trim(), sent: (i.raw && i.raw.reminders) || {},
      label: i.label || (i.kind === "deposit" ? "Deposit" : `Installment ${seq}`),
      course: o.order_line_items?.[0]?.name || "your ConfiDentist course",
      name: `${c.first_name || ""} ${c.last_name || ""}`.trim(),
      orderId: String(o.id || ""), raw: i.raw || {}, updatedAt: i.updated_at || null,
    };
  });

  const { send, skipped } = planReminders(full, today, {
    isExcludedOrder: (n) => TEST_ORDERS.has(n) || isPostponedOrder(n) || isHiddenOrder(n) || !!mergedInto(n),
    isPaidByCorrection: (n, s) => !!correctionFor(n)?.payments?.[s],
  });

  const summary = (p: PlannedReminder) => ({ order: p.row.orderNumber, payment: p.row.sequence, kind: p.kind, due: p.row.dueDate });
  const skippedOut = skipped.map((s) => ({ order: s.row.orderNumber, payment: s.row.sequence, due: s.row.dueDate, reason: s.reason }));
  if (dry) return NextResponse.json({ today, dry: true, wouldSend: send.map(summary), skipped: skippedOut });

  const key = emailKey();
  if (!key) return NextResponse.json({ today, error: "RESEND_API_KEY is not set; nothing sent.", wouldSend: send.length }, { status: 503 });
  const from = process.env.PAYMENT_EMAIL_FROM || "ConfiDentist <noreply@confidentist.ca>";

  const sent: any[] = [];
  const failed: any[] = [];
  for (const p of send) {
    const r = p.row as Full;
    const now = new Date().toISOString();
    // Claim the reminder first (only if the row hasn't changed since we read it), so two
    // runs at once can never both send it.
    const claimed = await supaUpdate(
      "order_installments",
      { raw: { ...r.raw, reminders: { ...r.sent, [p.key]: now } }, updated_at: now },
      { id: `eq.${r.id}`, updated_at: r.updatedAt ? `eq.${r.updatedAt}` : "is.null" },
    ).catch(() => []);
    if (!claimed?.length) { failed.push({ ...summary(p), error: "row changed; will retry next run" }); continue; }

    const msg = message(r, p);
    let ok = false, err = "";
    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "Idempotency-Key": `reminder-${r.id}-${p.key}` },
        body: JSON.stringify({ from, to: [r.email], cc: CC, reply_to: REPLY_TO, subject: msg.subject, text: msg.text, html: msg.html }),
      });
      ok = res.ok;
      if (!ok) err = String((await res.json().catch(() => ({})))?.message || res.status);
    } catch (e: any) { err = String(e?.message || e); }

    if (!ok) {
      // Release the claim so the next run tries again.
      await supaUpdate("order_installments", { raw: { ...r.raw, reminders: r.sent } }, { id: `eq.${r.id}` }).catch(() => {});
      failed.push({ ...summary(p), error: err });
      continue;
    }
    const what = p.kind === "due" ? "on the due date" : `${p.daysLeft} day${p.daysLeft === 1 ? "" : "s"} before the due date`;
    await supaInsert("order_notes", [{
      order_id: r.orderId,
      content: `Automatic payment reminder (${what}) emailed to ${r.email} for ${r.label} (${money(r.amount)} CAD, due ${longDate(r.dueDate!)}), cc ${CC.map((c) => c.split("@")[0] + "@").join(", ")}.`,
      author: "Automatic reminder", is_customer_note: false, date_created: now, created_at: now,
    }]).catch(() => {});
    sent.push(summary(p));
  }
  return NextResponse.json({ today, sent, failed, skipped: skippedOut });
}
