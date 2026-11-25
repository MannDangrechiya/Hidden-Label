import type { Metadata } from "next";
import Link from "next/link";
import { ErrorState, StatusChip, Table } from "@thl/ui";
import { formatINR, moneyFromRupees } from "@thl/shared";
import { fetchOrder, fulfilledOf } from "../../../../lib/api/orders";
import { fetchCurrentAdmin, roleAtLeast } from "../../../../lib/api/auth";
import { BackendError } from "../../../../lib/backend";
import { bespokeItemsOf, isBespokeStage } from "../../../../lib/bespoke";
import { BespokePipeline } from "./bespoke-pipeline";
import { OrderActionBar } from "./order-action-bar";

export const metadata: Metadata = { title: "Order detail" };

const STATUS_TONE: Record<string, "neutral" | "positive" | "warning" | "critical"> = {
  pending: "warning",
  completed: "positive",
  archived: "neutral",
  canceled: "critical",
  requires_action: "warning",
  not_fulfilled: "neutral",
  fulfilled: "positive",
  partially_fulfilled: "warning",
  shipped: "positive",
  delivered: "positive",
  not_paid: "warning",
  awaiting: "warning",
  captured: "positive",
  refunded: "neutral",
};

/** A-08 — Admin Order Detail: line items, action bar, and (A-10) payments/refunds read off the order. */
export default async function OrderDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  let order;
  let canAct = false;
  try {
    [order, canAct] = await Promise.all([
      fetchOrder(id),
      fetchCurrentAdmin().then((a) => roleAtLeast(a.role, "operations")),
    ]);
  } catch (error) {
    const message = error instanceof BackendError ? error.message : "Could not load this order.";
    return <ErrorState message={message} />;
  }

  const payments = (order.payment_collections ?? []).flatMap((pc) => pc.payments ?? []);
  const address = order.shipping_address;
  const bespokeItems = bespokeItemsOf(order.items);
  const rawStage = order.metadata?.["bespoke_stage"];
  const bespokeStage = isBespokeStage(rawStage) ? rawStage : null;
  const fulfilmentMode =
    order.metadata?.["fulfilment_mode"] === "store_pickup" ? "store_pickup" : "home_delivery";

  return (
    <div className="flex flex-col gap-8">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-display text-headline-lg">
            Order #{order.display_id !== undefined && order.display_id !== null ? order.display_id : id}
          </h1>
          <p className="font-sans text-body-sm text-on-surface-variant">
            {order.email ?? order.customer?.email ?? "Guest"} ·{" "}
            {order.created_at ? new Date(order.created_at).toLocaleString("en-IN") : "—"}
          </p>
          <p className="mt-1 font-mono text-label-caps uppercase text-muted">
            {fulfilmentMode === "store_pickup"
              ? "Collect in boutique · Steller, Sindhu Bhavan Road, Bodakdev"
              : "Home delivery · courier dispatch"}
          </p>
        </div>
        <div className="flex gap-2">
          <StatusChip tone={STATUS_TONE[order.status] ?? "neutral"}>{order.status}</StatusChip>
          <StatusChip tone={STATUS_TONE[order.fulfillment_status] ?? "neutral"}>
            {order.fulfillment_status}
          </StatusChip>
          <StatusChip tone={STATUS_TONE[order.payment_status] ?? "neutral"}>
            {order.payment_status}
          </StatusChip>
        </div>
      </div>

      {canAct ? <OrderActionBar orderId={order.id} /> : null}

      {bespokeItems.length > 0 ? (
        <BespokePipeline
          orderId={order.id}
          items={bespokeItems}
          currentStage={bespokeStage}
          canAct={canAct}
        />
      ) : null}

      <section>
        <h2 className="mb-3 font-display text-headline-sm">Items</h2>
        <Table
          columns={[
            { key: "title", header: "Item", sticky: true, render: (i) => i.title },
            { key: "qty", header: "Qty", render: (i) => i.quantity, align: "right" },
            { key: "fulfilled", header: "Fulfilled", render: (i) => fulfilledOf(i), align: "right" },
            { key: "unit", header: "Unit price", render: (i) => formatINR(moneyFromRupees(i.unit_price ?? 0)), align: "right" },
            {
              key: "total",
              header: "Total",
              align: "right",
              // Item totals can be omitted on orders created without tax lines; unit × qty is
              // the same figure Medusa would compute.
              render: (i) => formatINR(moneyFromRupees(i.total ?? (i.unit_price ?? 0) * i.quantity)),
            },
          ]}
          rows={order.items}
          rowKey={(i) => i.id}
        />
        <div className="mt-3 flex flex-col items-end gap-1 font-sans text-body-sm">
          {/* Medusa omits zero-value totals on some drafts/orders, so default to 0 rather than
              throwing on an undefined amount. */}
          <p>Subtotal: {formatINR(moneyFromRupees(order.subtotal ?? 0))}</p>
          <p>Shipping: {formatINR(moneyFromRupees(order.shipping_total ?? 0))}</p>
          <p>Tax: {formatINR(moneyFromRupees(order.tax_total ?? 0))}</p>
          <p className="font-mono text-currency-md">Total: {formatINR(moneyFromRupees(order.total ?? 0))}</p>
        </div>
      </section>

      <section className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div>
          <h2 className="mb-3 font-mono text-label-caps uppercase text-muted">Customer</h2>
          <div className="border border-line bg-surface p-4 font-sans text-body-sm">
            <p className="text-ink">{order.email ?? order.customer?.email ?? "Guest"}</p>
            {order.customer && (order.customer.first_name || order.customer.last_name) ? (
              <p className="text-on-surface-variant">
                {[order.customer.first_name, order.customer.last_name].filter(Boolean).join(" ")}
              </p>
            ) : null}
            {order.customer?.id ? (
              <Link
                href={`/customers/${order.customer.id}`}
                className="mt-1 inline-block font-mono text-label-caps uppercase text-ink underline"
              >
                Open customer record →
              </Link>
            ) : null}
          </div>
        </div>

        <div>
          <h2 className="mb-3 font-mono text-label-caps uppercase text-muted">Shipping address</h2>
          {address ? (
            <address className="not-italic font-sans text-body-sm text-on-surface-variant">
              {address.first_name} {address.last_name}
              <br />
              {address.address_1}
              {address.address_2 ? <>, {address.address_2}</> : null}
              <br />
              {address.city}, {address.province} {address.postal_code}
              <br />
              {address.country_code?.toUpperCase()}
              {address.phone ? (
                <>
                  <br />
                  {address.phone}
                </>
              ) : null}
            </address>
          ) : (
            <p className="font-sans text-body-sm text-muted">No shipping address on file.</p>
          )}
        </div>

        <div>
          <h2 className="mb-3 font-mono text-label-caps uppercase text-muted">Payments &amp; refunds</h2>
          {payments.length === 0 ? (
            <p className="font-sans text-body-sm text-muted">No payment attached to this order.</p>
          ) : (
            <div className="flex flex-col gap-4">
              {payments.map((payment) => (
                <div key={payment.id} className="border border-line p-4">
                  <div className="flex items-center justify-between">
                    <p className="font-sans text-body-sm">{payment.provider_id}</p>
                    <StatusChip tone={payment.captured_at ? "positive" : payment.canceled_at ? "critical" : "warning"}>
                      {payment.captured_at ? "Captured" : payment.canceled_at ? "Canceled" : "Pending"}
                    </StatusChip>
                  </div>
                  <p className="mt-1 font-mono text-currency-md">{formatINR(moneyFromRupees(payment.amount ?? 0))}</p>
                  {payment.refunds && payment.refunds.length > 0 ? (
                    <ul className="mt-2 flex flex-col gap-1 border-t border-line pt-2">
                      {payment.refunds.map((refund) => (
                        <li key={refund.id} className="font-sans text-body-sm text-on-surface-variant">
                          Refunded {formatINR(moneyFromRupees(refund.amount ?? 0))} on{" "}
                          {new Date(refund.created_at).toLocaleDateString("en-IN")}
                          {refund.note ? ` — ${refund.note}` : ""}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
