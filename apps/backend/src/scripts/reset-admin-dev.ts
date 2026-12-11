import type { ExecArgs } from "@medusajs/framework/types";
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils";

/**
 * Dev-only helper: creates a fresh admin user + emailpass identity with a known
 * password. Never run on production.
 */
export default async function resetAdminDev({ container }: ExecArgs) {
  if (process.env.NODE_ENV === "production") {
    throw new Error("Refusing to create a dev admin with a known password in production.");
  }

  const auth = container.resolve(Modules.AUTH) as unknown as {
    register: (...args: unknown[]) => Promise<unknown>;
  };
  const userModule = container.resolve(Modules.USER) as unknown as {
    createUsers: (p: unknown, shared?: unknown) => Promise<{ id: string }[]>;
  };
  const pg = container.resolve(ContainerRegistrationKeys.PG_CONNECTION) as {
    raw: (sql: string) => Promise<{ rows: Array<Record<string, unknown>> }>;
  };

  const email = "admin.dev@thehiddenlabel.test";
  const password = "AdminJourney2026!";

  const existing = await pg.raw(`select id from "user" where email = '${email}'`);
  if (existing.rows.length > 0) {
    const adminId = String(existing.rows[0].id);
    await pg.raw(`delete from auth_identity where app_metadata->>'user_id' = '${adminId}'`);
    await auth.register("emailpass", {
      actor_id: adminId,
      body: { email, password },
    });
    console.log(`admin password reset for existing user: ${adminId}`);
    return;
  }

  const created = (await userModule.createUsers([
    { email, first_name: "Local", last_name: "Admin" },
  ])) as unknown as Array<{ id: string }>;
  const admin = created[0];

  await auth.register({
    provider: "emailpass",
    actor_id: admin.id,
    input: { email, password },
  });

  const identity = await pg.raw(
    `select id, app_metadata from auth_identity where app_metadata->>'user_id' = '${admin.id}'`,
  );
  console.log(`admin user created: ${admin.id} / ${email}`);
  console.log("identity rows:", identity.rows.length);
}
