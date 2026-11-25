import { NextResponse } from "next/server";
import { fetchOrders } from "../../../../../lib/api/orders";
import { requireSessionToken } from "../../../../../lib/backend";
import { toCsv } from "../../../../../lib/csv";

/**
 * GSTR-1 B2C / B2B Statutory Tax Summary Export (Phase 6, P6-08).
 * Provides exact taxable turnover and CGST/SGST vs IGST tax breakdowns by Place of Supply.
 */
export async function GET() {
  await requireSessionToken();

  const rows: (string | number)[][] = [];
  let offset = 0;
  const limit = 100;

  for (let page = 0; page < 20; page += 1) {
    const result = await fetchOrders({ offset, limit });
    for (const order of result.orders) {
      if (order.status === "canceled") continue;

      // An invoice fully covered by a credit line reports current `total` 0 — file it at its
      // original value so the taxable turnover matches the order tax totals shown in the admin.
      const original = Number(order.original_total ?? 0);
      const invoice = Math.round(
        Number(order.total) === 0 && original > 0 ? original : Number(order.total),
      );
      // Tax is the order's REAL tax_total (Medusa computes it tax-inclusively: the invoice
      // value already contains the tax, so taxable = invoice − tax). Older orders in this
      // DB were created without tax lines (tax_total 0) — filing them at an assumed 18%
      // fabricated turnover, so never invent a rate. Rounded to whole rupees so float
      // artefacts (e.g. 7018.199999999997) never reach the CSV.
      const tax = Math.round(Number(order.tax_total ?? 0));
      const taxable = invoice - tax;

      // Determine Place of Supply
      const province = order.shipping_address?.province?.toLowerCase() ?? "";
      const isIntraState = province.includes("gujarat") || province.includes("gj");

      const cgst = isIntraState ? Math.round(tax / 2) : 0;
      const sgst = isIntraState ? tax - cgst : 0;
      const igst = isIntraState ? 0 : tax;

      rows.push([
        order.display_id,
        new Date(order.created_at).toISOString().slice(0, 10),
        "Invoice",
        order.shipping_address?.province ?? "Inter-State",
        `${taxable > 0 ? Math.round((tax / taxable) * 100) : 0}%`,
        taxable,
        cgst,
        sgst,
        igst,
        invoice,
      ]);
    }
    offset += limit;
    if (offset >= result.count) break;
  }

  const csv = toCsv(
    [
      "Invoice Number",
      "Invoice Date",
      "Document Type",
      "Place of Supply (State)",
      "Rate",
      "Taxable Value (INR)",
      "Central Tax CGST (INR)",
      "State Tax SGST (INR)",
      "Integrated Tax IGST (INR)",
      "Total Invoice Value (INR)",
    ],
    rows,
  );

  return new NextResponse(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="gstr1-summary-${new Date().toISOString().slice(0, 10)}.csv"`,
    },
  });
}
