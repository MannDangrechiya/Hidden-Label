import { hsnForProduct, moneyFromRupees, type Money } from "@thl/shared";
import { Price } from "@thl/ui";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { SizeOption } from "@/components/add-to-bag";
import { ProductBuyPanel } from "@/components/product-buy-panel";
import { ProductGallery } from "@/components/product-gallery";
import { ProductCardLink } from "@/components/product-card-link";
import { isApparelProduct } from "@/lib/catalog";
import { fitStudioEnabled, resaleEnabled } from "@/lib/feature-flags";
import { WishlistButton } from "@/components/wishlist-button";
import { PriceIndexCard } from "@/components/price-index-card";
import { InspectionViewer } from "@/components/inspection-viewer";
import { FitStudioWidget } from "@/components/fit-studio-widget";
import { ProductReviews } from "@/components/product-reviews";
import { DeliveryChecker } from "@/components/delivery-checker";
import { RETURN_WINDOW_DAYS } from "@/lib/return-window";
import {
  fetchResaleProductIndex,
  fetchInspectionCertificate,
  type VariantResaleData,
} from "@/lib/resale";
import {
  fetchProduct,
  fetchProducts,
  fetchWishlist,
  fetchProductReviews,
  fetchStock,
  isVariantAvailable,
  knownStock,
  MedusaError,
  type StoreProduct,
} from "@/lib/medusa";
import { getCurrentCustomer } from "@/lib/session";

export const dynamic = "force-dynamic";

interface PageProps {
  params: Promise<{ handle: string }>;
}

export async function generateMetadata({ params }: PageProps) {
  const { handle } = await params;
  try {
    const product = await fetchProduct(handle);
    return { title: product?.title ?? "Product" };
  } catch {
    return { title: "Product" };
  }
}

function sizesFor(
  product: StoreProduct,
  stockMap: Record<string, { available: number }>,
  resaleVariants?: VariantResaleData[],
): SizeOption[] {
  // The store API does not guarantee variant order; sizes are shown numerically (UK 7 → UK 10).
  const ordered = [...(product.variants ?? [])].sort((a, b) =>
    String(a.title ?? "").localeCompare(String(b.title ?? ""), undefined, { numeric: true }),
  );

  const asks = (resaleVariants ?? [])
    .map((v) => v.lowest_ask)
    .filter((a): a is number => typeof a === "number" && a > 0);
  const minAsk = asks.length > 0 ? Math.min(...asks) : null;

  return ordered.map((variant) => {
    const rv = resaleVariants?.find((v) => v.variant_id === variant.id);
    const ask = rv?.lowest_ask ?? variant.calculated_price?.calculated_amount ?? null;
    // Real availability wins when /store/catalog/stock answered for this variant: it already
    // nets reservations out of stock, which the store product API alone cannot express
    // (isVariantAvailable treats unknown inventory as selectable). When the stock read fails,
    // fall back to the store API heuristic — the cart remains the final authority.
    const stock = stockMap[variant.id];
    const quantity = typeof stock?.available === "number" ? stock.available : knownStock(variant);
    return {
      variantId: variant.id,
      label: variant.title ?? variant.sku ?? "One size",
      available: typeof stock?.available === "number" ? stock.available > 0 : isVariantAvailable(variant),
      quantity: quantity,
      lowestAsk: ask,
      highestBid: rv?.highest_bid ?? null,
      isLowestPriceInRun: ask !== null && minAsk !== null && ask === minAsk,
    };
  });
}

export default async function ProductPage({ params }: PageProps) {
  const { handle } = await params;

  // Resale orderbook and the Fit Studio are separately gated add-ons; when a flag is off the
  // matching data fetch and entry points are skipped entirely rather than rendered empty.
  const resaleOn = resaleEnabled();
  const fitStudioOn = fitStudioEnabled();

  let product: StoreProduct | null = null;
  let error: string | null = null;

  try {
    product = await fetchProduct(handle);
  } catch (caught) {
    error =
      caught instanceof MedusaError
        ? caught.message
        : `Unexpected error: ${caught instanceof Error ? caught.message : String(caught)}`;
  }

  if (error) {
    return (
      <main className="mx-auto w-full max-w-page px-margin py-sp-5 sm:px-margin-tablet lg:px-margin-desktop">
        <div role="alert" className="border border-error px-6 py-10">
          <h1 className="mb-2 font-display text-headline-sm text-error">Product unavailable</h1>
          <p className="font-sans text-body-sm text-on-surface-variant">{error}</p>
        </div>
      </main>
    );
  }

  if (!product) notFound();

  const resaleData = resaleOn ? await fetchResaleProductIndex(handle).catch(() => null) : null;
  // Real per-variant availability (stocked minus reserved) so sold-out sizes are disabled on the
  // PDP instead of failing only at add-to-cart with a backend error.
  const stockMap = await fetchStock((product.variants ?? []).map((v) => v.id)).catch(
    () => ({}) as Record<string, { available: number }>,
  );
  const sizes = sizesFor(product, stockMap, resaleData?.variants);
  const bespokeEnabled = isApparelProduct(product);
  const firstAvailable = (product.variants ?? []).find(
    (v) => sizes.find((s) => s.variantId === v.id)?.available ?? false,
  );
  const amount = firstAvailable?.calculated_price?.calculated_amount ?? null;
  const brand = typeof product.metadata?.brand === "string" ? product.metadata.brand : null;
  const soldOut = sizes.length > 0 && sizes.every((size) => !size.available);
  // Legal Metrology: MRP is the declared maximum retail price, which may sit above the current
  // selling price. Only show an MRP when product data actually declares one; the selling price
  // is shown as a price, never relabelled as MRP.
  const declaredMrp =
    typeof product.metadata?.mrp === "number" && product.metadata.mrp > 0
      ? product.metadata.mrp
      : null;

  const session = await getCurrentCustomer().catch(() => null);
  const sampleSerial = resaleData?.variants?.find((v) => v.inspection_summary?.unit_serial)
    ?.inspection_summary?.unit_serial;
  const inspection = sampleSerial
    ? await fetchInspectionCertificate(sampleSerial).catch(() => null)
    : null;

  let wishlistVariantIds = new Set<string>();
  if (session) {
    try {
      const items = await fetchWishlist(session.token);
      wishlistVariantIds = new Set(items.map((item) => item.variant_id));
    } catch {
      wishlistVariantIds = new Set();
    }
  }

  const reviewData = await fetchProductReviews(product.id).catch(() => ({
    reviews: [],
    stats: { count: 0, average_rating: 0, distribution: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 } },
  }));

  // Related pieces: real catalogue products sharing the same brand, this one excluded. Kept to
  // three so the row stays editorial rather than a second catalogue.
  let related: Array<{ product: StoreProduct; price: Money | null; available: boolean }> = [];
  if (brand) {
    try {
      const pool = await fetchProducts({ limit: 12 });
      related = pool.products
        .filter((candidate) => candidate.id !== product.id)
        .filter(
          (candidate) =>
            (typeof candidate.metadata?.brand === "string" ? candidate.metadata.brand : null) === brand,
        )
        .slice(0, 3)
        .map((candidate) => {
          const candidateAmount = candidate.variants?.[0]?.calculated_price?.calculated_amount;
          return {
            product: candidate,
            price:
              candidateAmount === null || candidateAmount === undefined
                ? null
                : moneyFromRupees(candidateAmount),
            available: (candidate.variants ?? []).some(isVariantAvailable),
          };
        });
    } catch {
      related = [];
    }
  }

  return (
    <main className="mx-auto w-full max-w-page px-margin pt-sp-4 pb-24 sm:px-margin-tablet md:pb-sp-4 lg:px-margin-desktop">
      <nav aria-label="Breadcrumb" className="mb-sp-3">
        <ol className="flex list-none gap-2 p-0 font-mono text-label-caps uppercase text-muted">
          <li>
            <Link href="/" className="text-muted no-underline hover:text-ink">
              Home
            </Link>
          </li>
          <li aria-hidden="true">/</li>
          <li>
            <Link href="/collections/all" className="text-muted no-underline hover:text-ink">
              Shop
            </Link>
          </li>
          <li aria-hidden="true">/</li>
          <li className="text-ink">{product.title}</li>
        </ol>
      </nav>

      <div className="grid gap-sp-4 lg:grid-cols-2 lg:gap-sp-5">
        <div className="flex min-w-0 flex-col gap-2">
          <ProductGallery title={product.title} thumbnail={product.thumbnail} images={product.images} />

          {/* 360° Inspection Viewer & Lab Authentication (AI-03) */}
          {inspection ? (
            <div className="mt-2">
              <InspectionViewer inspection={inspection} compact={false} />
            </div>
          ) : null}
        </div>

        <div className="flex min-w-0 flex-col gap-sp-4">
          <div className="flex flex-col gap-2 border-b border-line pb-sp-3">
            {brand ? (
              <span className="font-mono text-label-caps uppercase text-muted">{brand}</span>
            ) : null}
            <h1 className="font-display text-headline-lg uppercase">{product.title}</h1>
            <div className="flex items-baseline gap-3">
              <Price value={amount === null ? null : moneyFromRupees(amount)} size="lg" />
              {soldOut ? (
                <span className="font-mono text-label-caps uppercase text-muted">
                  Sold out — all sizes
                </span>
              ) : null}
            </div>
          </div>

          {/* Fit Studio Sizing Assistant (AI-04) — gated on NEXT_PUBLIC_FEATURE_FIT_STUDIO */}
          {fitStudioOn ? (
            <FitStudioWidget productTitle={product.title} productHandle={product.handle} />
          ) : null}

          <ProductBuyPanel
            sizes={sizes}
            productHandle={product.handle}
            productTitle={product.title}
            bespokeEnabled={bespokeEnabled}
            signedIn={Boolean(session)}
          />

          {/* Secondary Market Orderbook & The Price Index (AI-02) */}
          {resaleOn && resaleData && resaleData.variants.length > 0 ? (
            <PriceIndexCard
              variants={resaleData.variants}
              selectedVariantId={firstAvailable?.id}
              customerToken={session?.token ?? null}
            />
          ) : null}

          {firstAvailable ? (
            session ? (
              <WishlistButton
                variantId={firstAvailable.id}
                initialSaved={wishlistVariantIds.has(firstAvailable.id)}
              />
            ) : (
              <Link
                href="/login"
                className="inline-flex min-h-12 w-fit items-center justify-center border border-line px-6 py-3 font-mono text-label-caps uppercase tracking-[0.12em] text-muted no-underline transition-colors hover:border-ink hover:text-ink"
              >
                Sign in to save
              </Link>
            )
          ) : null}

          {product.description ? (
            <div className="border-t border-line pt-sp-3">
              <h2 className="mb-2 font-mono text-label-caps uppercase text-muted">Details</h2>
              <p className="font-sans text-body-sm text-on-surface-variant">{product.description}</p>
            </div>
          ) : null}

          {/* GAP-REG-04: Legal Metrology (Packaged Commodities) Rules declarations. */}
          <div className="border-t border-line pt-sp-3">
            <h2 className="mb-2 font-mono text-label-caps uppercase text-muted">
              Product declarations
            </h2>
            <dl className="m-0 grid grid-cols-[104px_minmax(0,1fr)] gap-y-1 font-sans text-body-sm text-on-surface-variant [&>dd]:break-words sm:grid-cols-[150px_minmax(0,1fr)]">
              <dt className="font-mono text-[11px] uppercase text-muted">Country of origin</dt>
              <dd className="m-0">
                {typeof product.metadata?.country_of_origin === "string" &&
                product.metadata.country_of_origin.trim()
                  ? product.metadata.country_of_origin
                  : "Declaration pending verification"}
              </dd>
              <dt className="font-mono text-[11px] uppercase text-muted">Net quantity</dt>
              <dd className="m-0">1 unit</dd>
              <dt className="font-mono text-[11px] uppercase text-muted">MRP</dt>
              <dd className="m-0">
                {declaredMrp === null
                  ? `₹${(amount ?? 0).toLocaleString("en-IN")} (selling price, inclusive of all taxes) — declared MRP to be published`
                  : `₹${declaredMrp.toLocaleString("en-IN")} inclusive of all taxes`}
              </dd>
              <dt className="font-mono text-[11px] uppercase text-muted">HSN</dt>
              <dd className="m-0">
                {typeof product.metadata?.hsn === "string"
                  ? product.metadata.hsn
                  : hsnForProduct(
                      product.title,
                      typeof product.metadata?.gender === "string" ? product.metadata.gender : null,
                    )}
              </dd>
              <dt className="font-mono text-[11px] uppercase text-muted">Marketed by</dt>
              <dd className="m-0">
                {process.env.BUSINESS_LEGAL_NAME ?? "The Hidden Label"}, Ahmedabad, Gujarat
              </dd>
              <dt className="font-mono text-[11px] uppercase text-muted">Consumer care</dt>
              <dd className="m-0">
                {process.env.SUPPORT_EMAIL ?? "grievance@thehiddenlabel.com"}
                {process.env.SUPPORT_PHONE ? ` · ${process.env.SUPPORT_PHONE}` : ""}
              </dd>
            </dl>
          </div>

          <div className="border-t border-line pt-sp-3">
            <h2 className="mb-2 font-mono text-label-caps uppercase text-muted">Shipping &amp; returns</h2>
            <p className="font-sans text-body-sm text-on-surface-variant mb-3">
              Dispatched in 2–4 working days. Returns accepted within the {RETURN_WINDOW_DAYS}-day
              policy window if the item is unworn with tags. All prices in INR, inclusive of duties
              and GST.
            </p>
            <DeliveryChecker />
          </div>
        </div>
      </div>

      {/* Related pieces — same brand, real catalogue products only. */}
      {related.length > 0 ? (
        <section aria-labelledby="related-heading" className="mt-sp-5 border-t border-line pt-sp-4">
          <h2 id="related-heading" className="mb-sp-3 font-display text-headline-md uppercase text-ink">
            More from {brand}
          </h2>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
            {related.map(({ product: candidate, price, available }) => (
              <ProductCardLink
                key={candidate.id}
                product={candidate}
                price={price}
                brand={brand}
                available={available}
              />
            ))}
          </div>
        </section>
      ) : null}

      {/* Verified Client Reviews & Ratings (Phase 5) */}
      <ProductReviews
        productId={product.id}
        initialReviews={reviewData.reviews}
        initialStats={reviewData.stats}
      />

      {reviewData.stats.count > 0 && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify({
              "@context": "https://schema.org",
              "@type": "Product",
              name: product.title,
              aggregateRating: {
                "@type": "AggregateRating",
                ratingValue: reviewData.stats.average_rating,
                reviewCount: reviewData.stats.count,
              },
            }),
          }}
        />
      )}
    </main>
  );
}
