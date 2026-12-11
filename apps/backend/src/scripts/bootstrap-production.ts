import type { ExecArgs } from "@medusajs/framework/types";
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils";
import {
  batchLinksWorkflow,
  createApiKeysWorkflow,
  createLocationFulfillmentSetWorkflow,
  createRegionsWorkflow,
  createSalesChannelsWorkflow,
  createServiceZonesWorkflow,
  createShippingOptionsWorkflow,
  createStockLocationsWorkflow,
  createUserAccountWorkflow,
  linkSalesChannelsToApiKeyWorkflow,
  linkSalesChannelsToStockLocationWorkflow,
} from "@medusajs/medusa/core-flows";
import { ensureIndiaTaxSetup } from "../lib/tax";

/**
 * `medusa exec ./src/scripts/bootstrap-production.ts` — first-time setup of an EMPTY production
 * database, after `medusa db:migrate`. The demo `seed.ts` refuses to run in production (it loads
 * sample products and a known admin password), so this is the production path.
 *
 * It creates only the structural records a store cannot run without — no products, brands,
 * customers or demo content:
 *   1. default sales channel
 *   2. India (INR) region, prepaid only (Razorpay when RAZORPAY_KEY_ID is set; never COD)
 *   3. India GST tax setup
 *   4. storefront publishable API key (printed at the end — put it in the storefront env)
 *   5. stock location, manual fulfilment provider, India service zone, shipping options
 *   6. the first admin owner, from BOOTSTRAP_ADMIN_EMAIL / BOOTSTRAP_ADMIN_PASSWORD
 *
 * Idempotent: every step checks for existing records, so it is safe to re-run. Shipping prices and
 * the warehouse address are starting values — edit them in the admin once you are live.
 *
 * Required env:
 *   BOOTSTRAP_ADMIN_EMAIL     e.g. owner@yourdomain.com
 *   BOOTSTRAP_ADMIN_PASSWORD  at least 12 characters; choose it yourself, never commit it
 * Optional env:
 *   BOOTSTRAP_WAREHOUSE_ADDRESS, BOOTSTRAP_WAREHOUSE_CITY, BOOTSTRAP_WAREHOUSE_POSTAL_CODE
 */

const MIN_PASSWORD_LENGTH = 12;
const KNOWN_WEAK_PASSWORDS = new Set(["AdminOwner!2026", "AdminJourney2026!", "supersecret", "password1234"]);

export default async function bootstrapProduction({ container }: ExecArgs) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER);
  const pg = container.resolve(ContainerRegistrationKeys.PG_CONNECTION);

  const adminEmail = process.env.BOOTSTRAP_ADMIN_EMAIL?.trim().toLowerCase();
  const adminPassword = process.env.BOOTSTRAP_ADMIN_PASSWORD;

  // Validate before changing anything, so a bad input does not leave a half-bootstrapped database.
  if (!adminEmail || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(adminEmail)) {
    throw new Error("BOOTSTRAP_ADMIN_EMAIL must be set to a valid email address.");
  }
  if (!adminPassword || adminPassword.length < MIN_PASSWORD_LENGTH || KNOWN_WEAK_PASSWORDS.has(adminPassword)) {
    throw new Error(
      `BOOTSTRAP_ADMIN_PASSWORD must be set to a strong password of at least ${MIN_PASSWORD_LENGTH} characters.`,
    );
  }

  const salesChannelService = container.resolve(Modules.SALES_CHANNEL);
  const regionService = container.resolve(Modules.REGION);
  const apiKeyService = container.resolve(Modules.API_KEY);
  const stockLocationService = container.resolve(Modules.STOCK_LOCATION);
  const fulfillmentService = container.resolve(Modules.FULFILLMENT);

  /* --- Sales channel ---------------------------------------------------- */
  const existingChannels = await salesChannelService.listSalesChannels({ name: "Default Sales Channel" });
  const salesChannel =
    existingChannels[0] ??
    (
      await createSalesChannelsWorkflow(container).run({
        input: {
          salesChannelsData: [{ name: "Default Sales Channel", description: "The Hidden Label storefront" }],
        },
      })
    ).result[0];

  /* --- Region (prepaid only) -------------------------------------------- */
  const regionPaymentProviders = process.env.RAZORPAY_KEY_ID ? ["pp_razorpay_razorpay"] : [];
  const existingRegions = await regionService.listRegions({ currency_code: "inr" });
  if (existingRegions.length === 0) {
    await createRegionsWorkflow(container).run({
      input: {
        regions: [
          { name: "India", currency_code: "inr", countries: ["in"], payment_providers: regionPaymentProviders },
        ],
      },
    });
    logger.info("region created: India (INR)");
  }

  /* --- GST tax ---------------------------------------------------------- */
  const tax = await ensureIndiaTaxSetup(pg);
  logger.info(`India GST region ready: ${tax.regionId}`);

  /* --- Publishable key -------------------------------------------------- */
  const existingKeys = await apiKeyService.listApiKeys({ type: "publishable" });
  let publishableToken = existingKeys[0]?.token;
  if (!publishableToken) {
    const created = await createApiKeysWorkflow(container).run({
      input: { api_keys: [{ title: "Storefront", type: "publishable", created_by: "bootstrap" }] },
    });
    const key = created.result[0];
    publishableToken = key?.token;
    if (key && salesChannel) {
      await linkSalesChannelsToApiKeyWorkflow(container).run({ input: { id: key.id, add: [salesChannel.id] } });
    }
  }

  /* --- Stock location --------------------------------------------------- */
  let stockLocation = (await stockLocationService.listStockLocations({}, { take: 1 }))[0];
  if (!stockLocation) {
    const createdLocation = await createStockLocationsWorkflow(container).run({
      input: {
        locations: [
          {
            name: "The Hidden Label Warehouse",
            address: {
              address_1: process.env.BOOTSTRAP_WAREHOUSE_ADDRESS ?? "Steller, 205, Sindhu Bhavan Road, Bodakdev",
              city: process.env.BOOTSTRAP_WAREHOUSE_CITY ?? "Ahmedabad",
              postal_code: process.env.BOOTSTRAP_WAREHOUSE_POSTAL_CODE ?? "380059",
              country_code: "in",
            },
          },
        ],
      },
    });
    stockLocation = createdLocation.result[0];
    logger.info(`stock location created: ${stockLocation?.id ?? "none"}`);
  }

  if (stockLocation && salesChannel) {
    await linkSalesChannelsToStockLocationWorkflow(container).run({
      input: { id: stockLocation.id, add: [salesChannel.id] },
    });
  }

  /* --- Manual fulfilment provider at the location ----------------------- */
  if (stockLocation) {
    const query = container.resolve(ContainerRegistrationKeys.QUERY);
    const { data: locations } = await query.graph({
      entity: "stock_location",
      fields: ["id", "fulfillment_providers.id"],
      filters: { id: stockLocation.id },
    });
    const enabled = ((locations[0]?.fulfillment_providers ?? []) as Array<{ id: string } | null>)
      .filter((provider): provider is { id: string } => Boolean(provider))
      .map((provider) => provider.id);

    if (!enabled.includes("manual_manual")) {
      await batchLinksWorkflow(container).run({
        input: {
          create: [
            {
              [Modules.STOCK_LOCATION]: { stock_location_id: stockLocation.id },
              [Modules.FULFILLMENT]: { fulfillment_provider_id: "manual_manual" },
            },
          ],
        },
      });
      logger.info("fulfillment provider enabled: manual_manual");
    }
  }

  /* --- Fulfilment set, service zone, shipping options -------------------- */
  if (stockLocation) {
    const setName = "The Hidden Label Shipping";
    if ((await fulfillmentService.listFulfillmentSets({ name: setName }, { take: 1 })).length === 0) {
      await createLocationFulfillmentSetWorkflow(container).run({
        input: { location_id: stockLocation.id, fulfillment_set_data: { name: setName, type: "shipping" } },
      });
      logger.info("fulfillment set created");
    }
    const fulfillmentSet = (await fulfillmentService.listFulfillmentSets({ name: setName }, { take: 1 }))[0];

    if (fulfillmentSet) {
      const zonesOf = async () =>
        (await fulfillmentService.listServiceZones({}, { take: 50 })).filter(
          (zone) => zone.fulfillment_set_id === fulfillmentSet.id,
        );

      if ((await zonesOf()).length === 0) {
        await createServiceZonesWorkflow(container).run({
          input: {
            data: [
              {
                fulfillment_set_id: fulfillmentSet.id,
                name: "India",
                geo_zones: [{ type: "country", country_code: "in" }],
              },
            ],
          },
        });
        logger.info("service zone created: India");
      }

      const serviceZone = (await zonesOf())[0];
      const profile = await pg("shipping_profile").first("id");

      if (serviceZone && profile) {
        const options = (await fulfillmentService.listShippingOptions({}, { take: 50 })).filter(
          (option) => option.service_zone_id === serviceZone.id,
        );
        if (options.length === 0) {
          const rules = [
            { attribute: "enabled_in_store", value: "true", operator: "eq" as const },
            { attribute: "is_return", value: "false", operator: "eq" as const },
          ];
          await createShippingOptionsWorkflow(container).run({
            input: [
              {
                name: "Standard delivery",
                service_zone_id: serviceZone.id,
                shipping_profile_id: profile.id,
                provider_id: "manual_manual",
                price_type: "flat",
                type: { label: "Standard", description: "3–6 working days", code: "standard" },
                prices: [{ currency_code: "inr", amount: 0 }],
                rules,
              },
              {
                name: "Express delivery",
                service_zone_id: serviceZone.id,
                shipping_profile_id: profile.id,
                provider_id: "manual_manual",
                price_type: "flat",
                type: { label: "Express", description: "1–2 working days", code: "express" },
                // Amounts are rupees, the same convention as product prices.
                prices: [{ currency_code: "inr", amount: 199 }],
                rules,
              },
            ],
          });
          logger.info("shipping options created: standard (free), express (₹199) — review in the admin");
        }
      }
    }
  }

  /* --- First admin owner ------------------------------------------------ */
  const existingAdmin = await pg("user").where({ email: adminEmail }).first("id");
  if (existingAdmin) {
    logger.info(`admin owner already present: ${adminEmail} (${existingAdmin.id})`);
  } else {
    const authModule = container.resolve(Modules.AUTH);
    const registration = await authModule.register("emailpass", { body: { email: adminEmail, password: adminPassword } });
    const authIdentityId = registration?.authIdentity?.id;
    if (!registration?.success || !authIdentityId) {
      throw new Error("The admin owner could not be registered.");
    }
    const { result: adminUser } = await createUserAccountWorkflow(container).run({
      input: {
        authIdentityId,
        // SEC-01: the role must be explicit in metadata — a user without a role is denied.
        userData: { email: adminEmail, first_name: "The Hidden Label", metadata: { role: "owner" } },
      },
    });
    logger.info(`admin owner created: ${adminEmail} (${adminUser.id}, role=owner)`);
  }

  logger.info("─".repeat(60));
  if (publishableToken) {
    logger.info("Storefront publishable key (set MEDUSA_PUBLISHABLE_KEY and NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY):");
    logger.info(`MEDUSA_PUBLISHABLE_KEY=${publishableToken}`);
  }
  logger.info("Production bootstrap complete.");
}
