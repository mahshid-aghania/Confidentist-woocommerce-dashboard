// Emails sent when a Stripe payment link is paid (called from the Stripe webhook on
// checkout.session.completed):
//   • Team notice — every paid payment link, to TEAM_EMAILS.
//   • Customer receipt — only for links whose metadata has auto_receipt = "yes"
//     (opt-in per link), sent to the payer's checkout email.
// Uses Resend; a Resend idempotency key per session + kind stops duplicate emails if
// Stripe delivers the same event twice.

// RULE (same as the website, lib/email/send.ts): new registrations go to the whole team
// including info@; installment payments go to the team WITHOUT info@confidentist.ca.
const TEAM_EMAILS = [
  "info@confidentist.ca",
  "admin@confidentist.ca",
  "shirin@confidentist.ca",
  "mahshid@confidentist.ca",
];
const INSTALLMENT_EMAILS = TEAM_EMAILS.filter((e) => e !== "info@confidentist.ca");

export function emailConfigured(): boolean {
  return !!(process.env.RESEND_API_KEY || process.env.RESEND_KEY || process.env.confi);
}

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const money = (cents: number, cur: string) =>
  `${cur.toUpperCase()} $${(cents / 100).toLocaleString("en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

async function send(key: string, idem: string, msg: { to: string[]; subject: string; html: string; text: string; replyTo?: string }) {
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "Idempotency-Key": idem },
    body: JSON.stringify({
      from: process.env.PAYMENT_EMAIL_FROM || "ConfiDentist <noreply@confidentist.ca>",
      to: msg.to,
      subject: msg.subject,
      html: msg.html,
      text: msg.text,
      ...(msg.replyTo ? { reply_to: msg.replyTo } : {}),
    }),
  });
  if (!res.ok) throw new Error(`Resend ${res.status}: ${(await res.text()).slice(0, 200)}`);
}

function rows(pairs: [string, string][]): { html: string; text: string } {
  const p = pairs.filter(([, v]) => v);
  return {
    html:
      '<table style="border-collapse:collapse;font:14px Arial,sans-serif">' +
      p.map(([k, v]) => `<tr><td style="padding:4px 14px 4px 0;color:#555">${esc(k)}</td><td style="padding:4px 0"><strong>${esc(v)}</strong></td></tr>`).join("") +
      "</table>",
    text: p.map(([k, v]) => `${k}: ${v}`).join("\n"),
  };
}

export async function notifyPaymentLinkPaid(session: any): Promise<{ team: boolean; receipt: boolean; skipped?: string }> {
  if (!session?.payment_link || session.payment_status !== "paid") return { team: false, receipt: false, skipped: "not a paid payment link" };
  const key = process.env.RESEND_API_KEY || process.env.RESEND_KEY || process.env.confi;
  if (!key) return { team: false, receipt: false, skipped: "email not configured" };

  const m = session.metadata || {};
  const cd = session.customer_details || {};
  const payerEmail = String(cd.email || "").trim();
  const name = String(m.customer_name || cd.name || "Customer");
  const amount = money(Number(session.amount_total || 0), String(session.currency || "cad"));
  const paidOn = new Date().toLocaleDateString("en-CA", {
    year: "numeric", month: "long", day: "numeric", timeZone: "America/Toronto",
  });
  const what = [m.course, m.installment ? `Installment ${m.installment}` : ""].filter(Boolean).join(" — ");
  const order = String(m.order_number || "").replace(/^#/, "");

  const details = rows([
    ["Student", name],
    ["Payer email", payerEmail],
    ["Order", order ? `#${order}` : ""],
    ["For", what],
    ["Reference", String(m.reference || m.wc_payment_id || "")],
    ["Amount paid", amount],
    ["Link amount", String(m.amount || "")],
    ["Paid on", paidOn],
    ["Stripe", `${session.payment_intent || session.id}`],
  ]);

  const out = { team: false, receipt: false };
  // A payment link tied to a plan payment (wc_payment_id like "58476-3", an installment id
  // or label) is an installment → no copy to info@. Anything else is treated as a registration.
  const isInstallment = !!(m.wc_payment_id || m.installment_id || m.installment);
  await send(key, `team-${session.id}`, {
    to: isInstallment ? INSTALLMENT_EMAILS : TEAM_EMAILS,
    subject: `Payment received: ${name}${order ? ` · #${order}` : ""}${m.installment ? ` · ${m.installment}` : ""} · ${amount}`,
    html: `<p style="font:14px Arial,sans-serif">A payment link was just paid. The dashboard has been updated.</p>${details.html}`,
    text: `A payment link was just paid. The dashboard has been updated.\n\n${details.text}`,
    replyTo: payerEmail || undefined,
  });
  out.team = true;

  if (String(m.auto_receipt || "").toLowerCase() === "yes" && payerEmail) {
    const r = rows([
      ["Name", name],
      ["Order", order ? `#${order}` : ""],
      ["For", what],
      ["Amount paid", amount],
      ["Tax", m.amount && /no canadian tax/i.test(m.amount) ? "No Canadian tax (billing address outside Canada)" : ""],
      ["Paid on", paidOn],
      ["Reference", String(m.reference || "")],
    ]);
    const first = name.split(" ")[0];
    await send(key, `receipt-${session.id}`, {
      to: [payerEmail],
      subject: `Payment receipt — ${what || "ConfiDentist"}`,
      html:
        `<p style="font:14px Arial,sans-serif">Hi ${esc(first)},</p><p style="font:14px Arial,sans-serif">Thank you — we've received your payment.</p>` +
        r.html +
        `<p style="font:14px Arial,sans-serif">Questions? Reply to this email.<br>ConfiDentist</p>`,
      text: `Hi ${first},\n\nThank you — we've received your payment.\n\n${r.text}\n\nQuestions? Reply to this email.\nConfiDentist`,
      replyTo: "info@confidentist.ca",
    });
    out.receipt = true;
  }
  return out;
}
