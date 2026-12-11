import type { MetadataRoute } from "next";

/**
 * Crawl rules. Indexing is opt-in (NEXT_PUBLIC_ALLOW_INDEXING=true); otherwise everything is
 * disallowed so previews and staging stay out of search results. Account, cart, checkout and
 * API paths are never crawlable.
 */
export default function robots(): MetadataRoute.Robots {
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "");
  if (process.env.NEXT_PUBLIC_ALLOW_INDEXING !== "true") {
    return { rules: { userAgent: "*", disallow: "/" } };
  }
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/account", "/cart", "/checkout", "/api", "/verify", "/design", "/reset-password"],
    },
    ...(siteUrl ? { sitemap: `${siteUrl}/sitemap.xml` } : {}),
  };
}
