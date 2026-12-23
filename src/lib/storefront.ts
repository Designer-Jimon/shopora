// SHOPORA storefront server helpers — PUBLIC, read-only tenant resolution for
// the customer-facing storefront. This is the most public tenant-isolation
// surface in the app: every query here is strictly scoped by the businessId
// resolved from the URL slug, and only ever exposes status='active' rows.

import prisma from '@/lib/prisma';
import { cache } from 'react';
import { cookies } from 'next/headers';
import { verifyAccessToken } from '@/lib/auth/jwt';
import { resolveTheme, type BusinessTheme } from '@/lib/theme';
import { serializeProduct, type SerializedProduct } from '@/lib/catalog';
import { resolveUnitPrice, type PricingRule } from '@/lib/pricing';
import { getActiveDiscountRules } from '@/lib/discounts';
import type { StorefrontDesignDoc } from '@/lib/storefront-design/types';

export type StorefrontBusiness = {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  category: string | null;
  phone: string | null;
  whatsappNumber: string | null;
  address: string | null;
  logoUrl: string | null;
  bannerUrl: string | null;
  theme: BusinessTheme;
};

const SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/;

/**
 * Resolve a tenant by its public slug. Returns null (→ notFound) when the slug
 * is malformed, the business does not exist, or it is not active. Theme is
 * merged over the code defaults via resolveTheme.
 *
 * Wrapped in React `cache()`: the storefront layout calls this from
 * generateMetadata + generateViewport + the layout body in the SAME render
 * pass, so dedupe turns 3 DB round-trips into 1.
 */
export const getStorefrontBusiness = cache(
  async (slugRaw: string): Promise<StorefrontBusiness | null> => {
    const slug = slugRaw.trim().toLowerCase();
    if (!SLUG_PATTERN.test(slug)) return null;

    const biz = await prisma.business.findUnique({
      where: { slug },
      select: {
        id: true,
        name: true,
        slug: true,
        description: true,
        category: true,
        phone: true,
        whatsappNumber: true,
        address: true,
        logoUrl: true,
        bannerUrl: true,
        themeConfig: true,
        isActive: true,
      },
    });

    if (!biz || !biz.isActive) return null;

    return {
      id: biz.id,
      name: biz.name,
      slug: biz.slug,
      description: biz.description,
      category: biz.category,
      phone: biz.phone,
      whatsappNumber: biz.whatsappNumber,
      address: biz.address,
      logoUrl: biz.logoUrl,
      bannerUrl: biz.bannerUrl,
      theme: resolveTheme(biz.themeConfig),
    };
  },
);

const PRODUCT_INCLUDE = {
  category: { select: { id: true, name: true, slug: true } },
  images: { select: { id: true, url: true, position: true } },
  variants: {
    select: {
      id: true,
      sku: true,
      color: true,
      size: true,
      weight: true,
      priceOverride: true,
      stockQuantity: true,
    },
  },
} as const;

export type StorefrontListParams = {
  businessId: string;
  q?: string;
  categoryId?: string;
  minPrice?: number;
  maxPrice?: number;
  sort?: string;
  page?: number;
  pageSize?: number;
  rules?: PricingRule[];
};

export type StorefrontListResult = {
  products: SerializedProduct[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};

const SORTS = new Set(['newest', 'price_asc', 'price_desc']);

/**
 * Public product listing. Only active products of the given business. The
 * effective price (from the pricing engine: base vs discountPrice vs active
 * store discounts) drives price range + sort; total reflects ALL matching
 * products. Catalog size is bounded by the Phase 9
 * product_limit stub (≤50), so in-memory filtering after one scoped query is
 * fine at this scale and keeps the effective-price semantics exact.
 */
export async function listStorefrontProducts(
  params: StorefrontListParams,
): Promise<StorefrontListResult> {
  const { businessId, q, categoryId, minPrice, maxPrice } = params;
  const sort = params.sort && SORTS.has(params.sort) ? (params.sort as string) : 'newest';
  const pageSize = Math.min(48, Math.max(1, params.pageSize ?? 12));
  const page = Math.max(1, Math.floor(params.page ?? 1));

  const where: Record<string, unknown> = { businessId, status: 'active' };
  if (q) {
    const term = q.trim();
    where.OR = [
      { name: { contains: term, mode: 'insensitive' } },
      { brand: { contains: term, mode: 'insensitive' } },
      { sku: { contains: term, mode: 'insensitive' } },
    ];
  }
  if (categoryId) where.categoryId = categoryId;

  const rows = await prisma.product.findMany({
    where,
    include: PRODUCT_INCLUDE,
  });

  const rules = params.rules ?? (await getActiveDiscountRules(businessId));
  const effOf = (p: SerializedProduct) =>
    resolveUnitPrice({
      base: p.price,
      discountPrice: p.discountPrice,
      productId: p.id,
      categoryId: p.categoryId,
      rules,
    }).unit;

  let list = rows.map((r) => serializeProduct(r));

  if (typeof minPrice === 'number' || typeof maxPrice === 'number') {
    list = list.filter((p) => {
      const eff = effOf(p);
      if (typeof minPrice === 'number' && eff < minPrice) return false;
      if (typeof maxPrice === 'number' && eff > maxPrice) return false;
      return true;
    });
  }

  if (sort === 'price_asc') list.sort((a, b) => effOf(a) - effOf(b));
  else if (sort === 'price_desc') list.sort((a, b) => effOf(b) - effOf(a));
  else list.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());

  const total = list.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(page, totalPages);
  const start = (safePage - 1) * pageSize;

  return {
    products: list.slice(start, start + pageSize),
    total,
    page: safePage,
    pageSize,
    totalPages,
  };
}

/** Newest active products for the storefront (homepage "New arrivals"). */
export async function listNewArrivals(businessId: string, take = 8, rules?: PricingRule[]): Promise<SerializedProduct[]> {
  const result = await listStorefrontProducts({ businessId, sort: 'newest', pageSize: take, rules });
  return result.products;
}

/** Categories that currently have at least one active product. */
export type StorefrontCategory = {
  id: string;
  name: string;
  slug: string;
  productCount: number;
};

export async function listStorefrontCategories(businessId: string): Promise<StorefrontCategory[]> {
  const [categories, counts] = await Promise.all([
    prisma.category.findMany({
      where: { businessId },
      orderBy: { name: 'asc' },
      select: { id: true, name: true, slug: true },
    }),
    prisma.product.groupBy({
      by: ['categoryId'],
      where: { businessId, status: 'active', categoryId: { not: null } },
      _count: { _all: true },
    }),
  ]);

  const countsMap = new Map<string, number>();
  for (const row of counts) {
    if (row.categoryId) countsMap.set(row.categoryId, row._count._all);
  }

  return categories
    .filter((c) => (countsMap.get(c.id) ?? 0) > 0)
    .map((c) => ({ id: c.id, name: c.name, slug: c.slug, productCount: countsMap.get(c.id) ?? 0 }));
}

/** Single active product by slug within a business (null → 404). */
export async function getStorefrontProduct(
  businessId: string,
  productSlug: string,
): Promise<SerializedProduct | null> {
  if (!productSlug.trim()) return null;
  const row = await prisma.product.findFirst({
    where: { businessId, slug: productSlug.trim(), status: 'active' },
    include: PRODUCT_INCLUDE,
  });
  return row ? serializeProduct(row) : null;
}

/** More active products from the same store, excluding current product. */
export async function listMoreFromShop(
  businessId: string,
  excludeProductId: string,
  take = 8,
): Promise<SerializedProduct[]> {
  const rows = await prisma.product.findMany({
    where: { businessId, status: 'active', id: { not: excludeProductId } },
    orderBy: { createdAt: 'desc' },
    take,
    include: PRODUCT_INCLUDE,
  });
  return rows.map((r) => serializeProduct(r));
}

/** Related products: same store, same category first, then other active store products. */
export async function listRelatedStoreProducts(
  businessId: string,
  product: { id: string; categoryId: string | null },
  take = 8,
): Promise<SerializedProduct[]> {
  const baseWhere = { businessId, status: 'active', id: { not: product.id } };
  const sameCategory = product.categoryId
    ? await prisma.product.findMany({
        where: { ...baseWhere, categoryId: product.categoryId },
        orderBy: { createdAt: 'desc' },
        take,
        include: PRODUCT_INCLUDE,
      })
    : [];

  const ids = new Set(sameCategory.map((p) => p.id));
  const remaining = take - sameCategory.length;
  const fallback =
    remaining > 0
      ? await prisma.product.findMany({
          where: { ...baseWhere, id: { notIn: [product.id, ...ids] } },
          orderBy: { createdAt: 'desc' },
          take: remaining,
          include: PRODUCT_INCLUDE,
        })
      : [];

  return [...sameCategory, ...fallback].map((r) => serializeProduct(r));
}

// ---------------------------------------------------------------------------
// Storefront Design Studio integration (Part 2)
//
// Exactly ONE design can be `published` per business (enforced by the API on
// PATCH). The storefront home renders that design as its hero when one exists
// and falls back to the default banner/gradient hero otherwise. `?preview=1`
// additionally shows the latest saved draft �?" but ONLY to the business's own
// staff (settings.read), never to the public or to other tenants.
// ---------------------------------------------------------------------------

function toDesignDoc(row: { canvas: unknown; elements: unknown }): StorefrontDesignDoc | null {
  if (!row || !row.canvas || !Array.isArray(row.elements)) return null;
  return { canvas: row.canvas as StorefrontDesignDoc['canvas'], elements: row.elements as StorefrontDesignDoc['elements'] };
}

/** The live (published) design for a store, if any. */
export async function getStorefrontPublishedDesign(businessId: string): Promise<StorefrontDesignDoc | null> {
  const row = await prisma.storefrontDesign.findFirst({
    where: { businessId, status: 'published' },
    orderBy: { updatedAt: 'desc' },
    select: { canvas: true, elements: true },
  });
  return row ? toDesignDoc(row) : null;
}

/** The latest saved design (any status) — only surfaced when canPreviewDraft. */
export async function getStorefrontLatestDesign(businessId: string): Promise<StorefrontDesignDoc | null> {
  const row = await prisma.storefrontDesign.findFirst({
    where: { businessId },
    orderBy: { updatedAt: 'desc' },
    select: { canvas: true, elements: true },
  });
  return row ? toDesignDoc(row) : null;
}

/**
 * Draft-preview authorization for the PUBLIC storefront. Returns true only for
 * the business's own staff with settings.read — the same permission the design
 * editor requires — so `?preview=1` never leaks another tenant's draft.
 */
export async function canPreviewDraft(businessId: string): Promise<boolean> {
  const token = (await cookies()).get('shopora_session')?.value;
  if (!token) return false;
  const claims = await verifyAccessToken(token, process.env.JWT_ACCESS_SECRET!);
  if (!claims?.sub || claims.role !== 'business_user' || claims.businessId !== businessId) return false;

  const staff = await prisma.businessStaff.findFirst({
    where: { userId: claims.sub, businessId, isActive: true },
    select: { role: { select: { permissions: { select: { permission: { select: { name: true } } } } } } },
  });
  if (!staff) return false;
  return staff.role.permissions.some((p) => p.permission.name === 'settings.read');
}