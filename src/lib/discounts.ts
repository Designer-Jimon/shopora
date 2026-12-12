// SHOPORA store discounts — SERVER-ONLY helpers (Phase C2a).
//
// Merchant-configured automatic discounts (StoreDiscount). Distinct from the
// platform `Coupon` model (Phase 10). Every function is scoped by the verified
// session businessId. Status is DERIVED here, never stored.

import prisma from '@/lib/prisma';
import { canUseFeature } from '@/lib/features';
import type { DiscountType, DiscountScope, PricingRule } from '@/lib/pricing';

export type DiscountStatus = 'scheduled' | 'active' | 'expired' | 'disabled';

/** Derive a discount's status from enabled + its date window (never stored). */
export function discountStatus(
  d: { enabled: boolean; startsAt: Date; endsAt: Date | null },
  now: Date = new Date(),
): DiscountStatus {
  if (!d.enabled) return 'disabled';
  if (now < d.startsAt) return 'scheduled';
  if (d.endsAt && now > d.endsAt) return 'expired';
  return 'active';
}

type DiscountWithJoins = {
  id: string;
  name: string;
  type: string;
  value: unknown;
  scope: string;
  startsAt: Date;
  endsAt: Date | null;
  enabled: boolean;
  createdAt: Date;
  updatedAt: Date;
  products: { productId: string }[];
  categories: { categoryId: string }[];
};

const INCLUDE_JOINS = {
  products: { select: { productId: true } },
  categories: { select: { categoryId: true } },
} as const;

export type DiscountRow = {
  id: string;
  name: string;
  type: DiscountType;
  value: number;
  scope: DiscountScope;
  startsAt: Date;
  endsAt: Date | null;
  enabled: boolean;
  status: DiscountStatus;
  productIds: string[];
  categoryIds: string[];
  createdAt: Date;
  updatedAt: Date;
};

function toRow(d: DiscountWithJoins, now = new Date()): DiscountRow {
  return {
    id: d.id,
    name: d.name,
    type: d.type as DiscountType,
    value: Number(d.value),
    scope: d.scope as DiscountScope,
    startsAt: d.startsAt,
    endsAt: d.endsAt,
    enabled: d.enabled,
    status: discountStatus(d, now),
    productIds: d.products.map((p) => p.productId),
    categoryIds: d.categories.map((c) => c.categoryId),
    createdAt: d.createdAt,
    updatedAt: d.updatedAt,
  };
}

/**
 * Active pricing rules for a business — the rules the pricing engine applies.
 * Returns [] when the plan feature is disabled (single server-side switch in
 * src/lib/features.ts) or when nothing is active.
 */
export async function getActiveDiscountRules(
  businessId: string,
  now: Date = new Date(),
): Promise<PricingRule[]> {
  if (!(await canUseFeature(businessId, 'discounts_coupons'))) return [];

  const rows = await prisma.storeDiscount.findMany({
    where: {
      businessId,
      enabled: true,
      startsAt: { lte: now },
      OR: [{ endsAt: null }, { endsAt: { gte: now } }],
    },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    include: INCLUDE_JOINS,
  });

  return rows.map((d) => ({
    id: d.id,
    type: d.type as DiscountType,
    value: Number(d.value),
    scope: d.scope as DiscountScope,
    productIds: d.products.map((p) => p.productId),
    categoryIds: d.categories.map((c) => c.categoryId),
  }));
}

// ------------------------------------------------------------------
// Dashboard CRUD
// ------------------------------------------------------------------

export type ListDiscountsParams = { q?: string; status?: DiscountStatus | 'all' };

export async function listDiscounts(
  businessId: string,
  params: ListDiscountsParams = {},
): Promise<DiscountRow[]> {
  const where: Record<string, unknown> = { businessId };
  if (params.q && params.q.trim()) {
    where.name = { contains: params.q.trim(), mode: 'insensitive' };
  }

  const rows = await prisma.storeDiscount.findMany({
    where,
    orderBy: { createdAt: 'desc' },
    include: INCLUDE_JOINS,
  });

  const now = new Date();
  const mapped = rows.map((d) => toRow(d, now));
  if (params.status && params.status !== 'all') {
    return mapped.filter((d) => d.status === params.status);
  }
  return mapped;
}

/** Products + categories for the discount scope picker (this business only). */
export async function listDiscountTargets(
  businessId: string,
): Promise<{ products: { id: string; name: string }[]; categories: { id: string; name: string }[] }> {
  const [products, categories] = await Promise.all([
    prisma.product.findMany({
      where: { businessId },
      orderBy: { name: 'asc' },
      select: { id: true, name: true },
    }),
    prisma.category.findMany({
      where: { businessId },
      orderBy: { name: 'asc' },
      select: { id: true, name: true },
    }),
  ]);
  return { products, categories };
}

export async function getDiscount(businessId: string, id: string): Promise<DiscountRow | null> {
  const d = await prisma.storeDiscount.findFirst({
    where: { id, businessId },
    include: INCLUDE_JOINS,
  });
  return d ? toRow(d) : null;
}

export type DiscountInput = {
  name: string;
  type: DiscountType;
  value: number;
  scope: DiscountScope;
  startsAt: Date;
  endsAt: Date | null;
  enabled: boolean;
  productIds: string[];
  categoryIds: string[];
};

function joinTargets(scope: DiscountScope, input: DiscountInput) {
  return {
    productIds: scope === 'products' ? input.productIds : [],
    categoryIds: scope === 'categories' ? input.categoryIds : [],
  };
}

export async function createDiscount(
  businessId: string,
  input: DiscountInput,
): Promise<DiscountRow> {
  const { productIds, categoryIds } = joinTargets(input.scope, input);

  const created = await prisma.$transaction(async (tx) => {
    const d = await tx.storeDiscount.create({
      data: {
        businessId,
        name: input.name,
        type: input.type,
        value: input.value,
        scope: input.scope,
        startsAt: input.startsAt,
        endsAt: input.endsAt,
        enabled: input.enabled,
      },
    });
    if (productIds.length > 0) {
      await tx.storeDiscountProduct.createMany({
        data: productIds.map((productId) => ({ discountId: d.id, productId })),
        skipDuplicates: true,
      });
    }
    if (categoryIds.length > 0) {
      await tx.storeDiscountCategory.createMany({
        data: categoryIds.map((categoryId) => ({ discountId: d.id, categoryId })),
        skipDuplicates: true,
      });
    }
    return tx.storeDiscount.findUniqueOrThrow({ where: { id: d.id }, include: INCLUDE_JOINS });
  });

  return toRow(created);
}

export async function updateDiscount(
  businessId: string,
  id: string,
  input: DiscountInput,
): Promise<DiscountRow | null> {
  const existing = await prisma.storeDiscount.findFirst({ where: { id, businessId }, select: { id: true } });
  if (!existing) return null;

  const { productIds, categoryIds } = joinTargets(input.scope, input);

  const updated = await prisma.$transaction(async (tx) => {
    await tx.storeDiscount.update({
      where: { id },
      data: {
        name: input.name,
        type: input.type,
        value: input.value,
        scope: input.scope,
        startsAt: input.startsAt,
        endsAt: input.endsAt,
        enabled: input.enabled,
      },
    });
    await tx.storeDiscountProduct.deleteMany({ where: { discountId: id } });
    await tx.storeDiscountCategory.deleteMany({ where: { discountId: id } });
    if (productIds.length > 0) {
      await tx.storeDiscountProduct.createMany({
        data: productIds.map((productId) => ({ discountId: id, productId })),
        skipDuplicates: true,
      });
    }
    if (categoryIds.length > 0) {
      await tx.storeDiscountCategory.createMany({
        data: categoryIds.map((categoryId) => ({ discountId: id, categoryId })),
        skipDuplicates: true,
      });
    }
    return tx.storeDiscount.findUniqueOrThrow({ where: { id }, include: INCLUDE_JOINS });
  });

  return toRow(updated);
}

export async function setDiscountEnabled(
  businessId: string,
  id: string,
  enabled: boolean,
): Promise<DiscountRow | null> {
  const existing = await prisma.storeDiscount.findFirst({ where: { id, businessId }, select: { id: true } });
  if (!existing) return null;
  const updated = await prisma.storeDiscount.update({
    where: { id },
    data: { enabled },
    include: INCLUDE_JOINS,
  });
  return toRow(updated);
}

export async function deleteDiscount(businessId: string, id: string): Promise<boolean> {
  const existing = await prisma.storeDiscount.findFirst({ where: { id, businessId }, select: { id: true } });
  if (!existing) return false;
  await prisma.storeDiscount.delete({ where: { id } });
  return true;
}

export type DiscountInputError = { field: string; message: string };

export type ParseDiscountResult =
  | { ok: true; input: DiscountInput }
  | { ok: false; errors: DiscountInputError[] };

/**
 * Validate + tenant-check a discount payload from an API body. Shared by the
 * create (POST) and update (PATCH) routes. Ownership of every referenced
 * product/category is verified against the caller's businessId — a client can
 * never attach another tenant's rows to a discount.
 */
export async function parseDiscountInput(
  businessId: string,
  body: Record<string, unknown>,
): Promise<ParseDiscountResult> {
  const errors: DiscountInputError[] = [];

  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (!name) errors.push({ field: 'name', message: 'Name is required' });

  const type = body.type;
  if (type !== 'percent' && type !== 'fixed') {
    errors.push({ field: 'type', message: "Type must be 'percent' or 'fixed'" });
  }

  const value = Number(body.value);
  if (!Number.isFinite(value)) {
    errors.push({ field: 'value', message: 'Value must be a number' });
  } else if (type === 'percent' && (value <= 0 || value > 100)) {
    errors.push({ field: 'value', message: 'Percentage must be between 1 and 100' });
  } else if (type === 'fixed' && value <= 0) {
    errors.push({ field: 'value', message: 'Fixed amount must be greater than 0' });
  }

  const scope = body.scope;
  if (scope !== 'all' && scope !== 'products' && scope !== 'categories') {
    errors.push({ field: 'scope', message: "Scope must be 'all', 'products' or 'categories'" });
  }

  const startsAt = body.startsAt != null && body.startsAt !== '' ? new Date(body.startsAt as string) : new Date();
  if (isNaN(startsAt.getTime())) errors.push({ field: 'startsAt', message: 'Start date is invalid' });

  let endsAt: Date | null = null;
  if (body.endsAt != null && body.endsAt !== '') {
    endsAt = new Date(body.endsAt as string);
    if (isNaN(endsAt.getTime())) {
      errors.push({ field: 'endsAt', message: 'End date is invalid' });
      endsAt = null;
    } else if (!isNaN(startsAt.getTime()) && endsAt <= startsAt) {
      errors.push({ field: 'endsAt', message: 'End date must be after the start date' });
    }
  }

  const enabled = body.enabled === undefined ? true : Boolean(body.enabled);

  const productIds = Array.isArray(body.productIds)
    ? (body.productIds as unknown[]).filter((x): x is string => typeof x === 'string')
    : [];
  const categoryIds = Array.isArray(body.categoryIds)
    ? (body.categoryIds as unknown[]).filter((x): x is string => typeof x === 'string')
    : [];

  if (scope === 'products' && productIds.length === 0) {
    errors.push({ field: 'productIds', message: 'Select at least one product' });
  }
  if (scope === 'categories' && categoryIds.length === 0) {
    errors.push({ field: 'categoryIds', message: 'Select at least one category' });
  }

  // Tenant isolation: referenced rows must belong to this business.
  if (scope === 'products' && productIds.length > 0) {
    const owned = await prisma.product.count({ where: { businessId, id: { in: productIds } } });
    if (owned !== new Set(productIds).size) {
      errors.push({ field: 'productIds', message: 'One or more products do not belong to this business' });
    }
  }
  if (scope === 'categories' && categoryIds.length > 0) {
    const owned = await prisma.category.count({ where: { businessId, id: { in: categoryIds } } });
    if (owned !== new Set(categoryIds).size) {
      errors.push({ field: 'categoryIds', message: 'One or more categories do not belong to this business' });
    }
  }

  if (errors.length > 0) return { ok: false, errors };

  return {
    ok: true,
    input: {
      name,
      type: type as DiscountType,
      value,
      scope: scope as DiscountScope,
      startsAt,
      endsAt,
      enabled,
      productIds: scope === 'products' ? [...new Set(productIds)] : [],
      categoryIds: scope === 'categories' ? [...new Set(categoryIds)] : [],
    },
  };
}
