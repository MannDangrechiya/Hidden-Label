import "server-only";
import { backendFetch } from "../backend";

export type ProductStatus = "draft" | "proposed" | "published" | "rejected";

export interface AdminVariantPrice {
  id?: string;
  currency_code: string;
  amount: number;
}

export interface AdminVariant {
  id: string;
  title: string;
  sku: string | null;
  manage_inventory: boolean;
  allow_backorder: boolean;
  options?: Record<string, string>;
  prices?: AdminVariantPrice[];
  inventory_quantity?: number;
}

export interface AdminProduct {
  id: string;
  title: string;
  handle: string;
  subtitle: string | null;
  description: string | null;
  status: ProductStatus;
  thumbnail: string | null;
  images?: { id: string; url: string }[];
  options?: { id: string; title: string; values?: { value: string }[] }[];
  variants?: AdminVariant[];
  categories?: { id: string; name: string }[];
  metadata?: Record<string, unknown> | null;
  created_at: string;
  updated_at: string;
}

export interface ProductListResult {
  products: AdminProduct[];
  count: number;
  offset: number;
  limit: number;
}

const LIST_FIELDS =
  "id,title,handle,status,thumbnail,created_at,updated_at,*categories,*variants";
const DETAIL_FIELDS =
  "id,title,handle,subtitle,description,status,thumbnail,metadata,*variants,*variants.prices,*variants.options,*options,*options.values,*categories,*images";

/**
 * Medusa 2.x does not decorate variants with `inventory_quantity` on the admin
 * /admin/products endpoints (only the store endpoints and GET /admin/product-variants
 * compute it — see @medusajs/medusa api/utils/middlewares/products/variant-inventory-quantity).
 * Fetch the quantities from the variants endpoint separately and merge them in, so the
 * product list stock column and the detail variants table show real stock instead of 0/—.
 */
async function attachInventoryQuantity(products: AdminProduct[]): Promise<void> {
  const variantIds = products.flatMap((p) => (p.variants ?? []).map((v) => v.id));
  if (variantIds.length === 0) return;

  const search = new URLSearchParams();
  search.set("limit", String(variantIds.length));
  search.set("fields", "id,inventory_quantity");
  for (const id of variantIds) search.append("id[]", id);
  const { variants } = await backendFetch<{
    variants: { id: string; inventory_quantity?: number }[];
  }>(`/admin/product-variants?${search.toString()}`);

  const byId = new Map(variants.map((v) => [v.id, v.inventory_quantity ?? 0]));
  for (const product of products) {
    for (const variant of product.variants ?? []) {
      variant.inventory_quantity = byId.get(variant.id);
    }
  }
}

export async function fetchProducts(params?: {
  limit?: number;
  offset?: number;
  q?: string;
  status?: ProductStatus[];
}): Promise<ProductListResult> {
  const search = new URLSearchParams();
  search.set("limit", String(params?.limit ?? 20));
  search.set("offset", String(params?.offset ?? 0));
  search.set("fields", LIST_FIELDS);
  if (params?.q) search.set("q", params.q);
  if (params?.status) for (const s of params.status) search.append("status[]", s);
  const result = await backendFetch<ProductListResult>(`/admin/products?${search.toString()}`);
  await attachInventoryQuantity(result.products);
  return result;
}

export async function fetchProduct(id: string): Promise<AdminProduct> {
  const { product } = await backendFetch<{ product: AdminProduct }>(
    `/admin/products/${id}?fields=${encodeURIComponent(DETAIL_FIELDS)}`,
  );
  await attachInventoryQuantity([product]);
  return product;
}

export interface ProductInput {
  title: string;
  subtitle?: string | null;
  description?: string | null;
  handle?: string;
  status?: ProductStatus;
  thumbnail?: string | null;
  images?: { url: string }[];
  categories?: { id: string }[];
  sales_channels?: { id: string }[];
  options?: { title: string; values: string[] }[];
  variants?: {
    title: string;
    sku?: string | null;
    manage_inventory?: boolean;
    options?: Record<string, string>;
    prices: { currency_code: string; amount: number }[];
  }[];
  metadata?: Record<string, unknown> | null;
}

export async function createProduct(input: ProductInput): Promise<AdminProduct> {
  const { product } = await backendFetch<{ product: AdminProduct }>("/admin/products", {
    method: "POST",
    body: input,
  });
  return product;
}

export interface ProductUpdateInput {
  title?: string;
  subtitle?: string | null;
  description?: string | null;
  status?: ProductStatus;
  thumbnail?: string | null;
  images?: { url: string }[];
  categories?: { id: string }[];
  metadata?: Record<string, unknown> | null;
}

export async function updateProduct(id: string, input: ProductUpdateInput): Promise<AdminProduct> {
  const { product } = await backendFetch<{ product: AdminProduct }>(`/admin/products/${id}`, {
    method: "POST",
    body: input,
  });
  return product;
}

export async function setProductStatus(id: string, status: ProductStatus): Promise<AdminProduct> {
  return updateProduct(id, { status });
}

export async function deleteProduct(id: string): Promise<void> {
  await backendFetch(`/admin/products/${id}`, { method: "DELETE" });
}

export async function upsertVariants(
  productId: string,
  payload: {
    create?: {
      title: string;
      sku?: string | null;
      options?: Record<string, string>;
      prices: { currency_code: string; amount: number }[];
    }[];
    update?: {
      id: string;
      title?: string;
      sku?: string | null;
      prices?: { id?: string; currency_code: string; amount: number }[];
    }[];
    delete?: string[];
  },
): Promise<AdminProduct> {
  const { product } = await backendFetch<{ product: AdminProduct }>(
    `/admin/products/${productId}/variants/batch`,
    { method: "POST", body: payload },
  );
  return product;
}

export interface SalesChannel {
  id: string;
  name: string;
}

/** Used to attach a newly created product to the storefront's sales channel. */
export async function fetchDefaultSalesChannel(): Promise<SalesChannel | null> {
  const { sales_channels } = await backendFetch<{ sales_channels: SalesChannel[] }>(
    "/admin/sales-channels?limit=1",
  );
  return sales_channels[0] ?? null;
}
