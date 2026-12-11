import type { ExecArgs } from "@medusajs/framework/types";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";

/**
 * One-off data repair: sync `raw_stocked_quantity` from the operator-intended
 * `stocked_quantity` on every inventory level where the two drifted apart.
 *
 * Why this exists: historical custom stock writers (admin stock adjustment, PO receive, resale
 * publish-inventory, RMA restock) updated only the legacy bigint column, while Medusa's
 * inventory service computes availability from the bignum `raw_*` representation. Restocked or
 * corrected sizes therefore kept selling as their pre-adjustment quantity, and in the worst
 * case a restock to a higher number still reported sold out at checkout.
 *
 * The legacy column is treated as the source of truth here because the stock-movement ledger
 * (whose `balance_after` values come from the custom writers) agrees with it on the affected
 * rows. Safe to run repeatedly: it is a no-op once every level is consistent.
 */
export default async function repairRawStocked({ container }: ExecArgs) {
  const pg = container.resolve(ContainerRegistrationKeys.PG_CONNECTION) as {
    raw: (sql: string) => Promise<{ rows: Record<string, unknown>[] }>;
  };

  const mismatched = await pg.raw(
    `select inventory_item_id, location_id, stocked_quantity,
            raw_stocked_quantity->>'value' as raw_stocked
       from inventory_level
      where raw_stocked_quantity is null
         or (raw_stocked_quantity->>'value')::numeric <> stocked_quantity
      order by inventory_item_id`,
  );

  if (mismatched.rows.length === 0) {
    console.log("No drifted inventory levels found. Nothing to do.");
    return;
  }

  console.log(`Repairing ${mismatched.rows.length} drifted inventory level(s):`);
  for (const row of mismatched.rows) {
    console.log(
      `  ${row.inventory_item_id} @ ${row.location_id}: raw ${row.raw_stocked} -> ${row.stocked_quantity}`,
    );
  }

  await pg.raw(
    `update inventory_level
        set raw_stocked_quantity = jsonb_build_object('value', stocked_quantity::text, 'precision', 20),
            updated_at = now()
      where raw_stocked_quantity is null
         or (raw_stocked_quantity->>'value')::numeric <> stocked_quantity`,
  );

  const after = await pg.raw(
    `select count(*)::int as remaining from inventory_level
      where raw_stocked_quantity is null
         or (raw_stocked_quantity->>'value')::numeric <> stocked_quantity`,
  );
  console.log(`Done. Remaining drifted levels: ${after.rows[0].remaining}`);
}
