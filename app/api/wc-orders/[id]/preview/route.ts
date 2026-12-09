import { NextResponse } from "next/server";
import { getOrder } from "@/lib/wc";
import { mapOrder, formatMoney } from "@/lib/wc-orders";
import { getInstallmentDetailByOrderNumber } from "@/lib/db";
import { chargesByEmail } from "@/lib/stripe";
import { buildGlance, fromInstallmentRows, singlePayment, torontoToday } from "@/lib/payments-glance";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Read-only order preview, backed by the live WooCommerce order.
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!/^\d+$/.test(id)) {
    return NextResponse.json({ error: "Invalid order id." }, { status: 400 });
  }
  try {
    const o = await getOrder(id);
    const row = mapOrder(o);
    const items = (o.line_items || []).map((li: any) => ({
      name: li.name,
      quantity: li.quantity,
      total: formatMoney(parseFloat(li.total || "0")),
    }));
    // Payments at a glance (dashboard DB installments matched to Stripe).
    const detail = await getInstallmentDetailByOrderNumber(row.number).catch(() => null);
    const planInsts = detail ? fromInstallmentRows(detail.installments, row.number) : [];
    const insts = planInsts.length ? planInsts : [singlePayment({
      total: row.total,
      status: o.status,
      createdAt: o.date_created_gmt ? `${o.date_created_gmt}Z` : o.date_created || null,
      paidAt: o.date_paid_gmt ? `${o.date_paid_gmt}Z` : o.date_paid || null,
    })];
    const email = o.billing?.email || "";
    const charges = insts.length && email
      ? await chargesByEmail(email, o.date_created_gmt ? `${o.date_created_gmt}Z` : o.date_created).catch(() => [])
      : [];
    const glance = insts.length ? buildGlance(insts, charges, torontoToday()) : [];
    return NextResponse.json({
      glance,
      number: row.number,
      statusLabel: row.statusLabel,
      dateLabel: row.dateLabel,
      customerName: row.customerName,
      email: o.billing?.email || "",
      phone: o.billing?.phone || "",
      origin: row.origin,
      paymentMethod: o.payment_method_title || o.payment_method || "",
      items,
      orderTotal: formatMoney(row.total),
    });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "Failed to load order." }, { status: 502 });
  }
}
