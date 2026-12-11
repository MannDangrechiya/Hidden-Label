import type { MetadataRoute } from "next";
import { fetchBrands, fetchProducts } from "@/lib/medusa";

// Built from live catalogue data on each request.
export const dynamic = "force-dynamic";

const STATIC_PATHS = ["", "/collections/all", "/brands", "/about", "/authenticity", "/size-guide", "/support", "/policies/grievance"];
const PAGE_SIZE = 100;
const MAX_PRODUCTS = 2000;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "");
  if (!siteUrl || process.env.NEXT_PUBLIC_ALLOW_INDEXING !== "true") return [];

  const now = new Date();
  const entries: MetadataRoute.Sitemap = STATIC_PATHS.map((path) => ({
    url: `${siteUrl}${path}`,
    lastModified: now,
  }));

  // A catalogue failure must not break the sitemap: serve the static entries instead.
  try {
    const { brands } = await fetchBrands();
    for (const brand of brands) entries.push({ url: `${siteUrl}/brands/${brand.handle}`, lastModified: now });
  } catch {
    // ignore
  }

  try {
    for (let offset = 0; offset < MAX_PRODUCTS; offset += PAGE_SIZE) {
      const page = await fetchProducts({ limit: PAGE_SIZE, offset });
      for (const product of page.products) {
        entries.push({
          url: `${siteUrl}/products/${product.handle}`,
          lastModified: product.created_at ? new Date(product.created_at) : now,
        });
      }
      if (page.products.length < PAGE_SIZE) break;
    }
  } catch {
    // ignore
  }

  return entries;
}
