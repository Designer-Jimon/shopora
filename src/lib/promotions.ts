import prisma from '@/lib/prisma';
import { canUseFeature } from '@/lib/features';
import { getR2PublicBaseUrl } from '@/lib/storage';

export type PromotionStatus = 'scheduled' | 'active' | 'expired' | 'disabled';
export type PromotionPlacement = 'home_strip' | 'home_mid';
export type PromotionLinkType = 'none' | 'product' | 'category' | 'discount' | 'external_url';

export const PROMOTION_PLACEMENTS: PromotionPlacement[] = ['home_strip', 'home_mid'];
export const PROMOTION_LINK_TYPES: PromotionLinkType[] = ['none', 'product', 'category', 'discount', 'external_url'];
export const MAX_ACTIVE_PROMOTIONS = 10;

export function promotionStatus(
  p: { enabled: boolean; startsAt: Date; endsAt: Date | null },
  now: Date = new Date(),
): PromotionStatus {
  if (!p.enabled) return 'disabled';
  if (now < p.startsAt) return 'scheduled';
  if (p.endsAt && now > p.endsAt) return 'expired';
  return 'active';
}

type PromotionRowDb = {
  id: string;
  name: string;
  title: string;
  subtitle: string | null;
  imageUrl: string | null;
  ctaLabel: string | null;
  linkType: string;
  linkProductId: string | null;
  linkCategoryId: string | null;
  linkDiscountId: string | null;
  externalUrl: string | null;
  placement: string;
  sortOrder: number;
  startsAt: Date;
  endsAt: Date | null;
  enabled: boolean;
  createdAt: Date;
  updatedAt: Date;
};

export type PromotionRow = {
  id: string;
  name: string;
  title: string;
  subtitle: string | null;
  imageUrl: string | null;
  ctaLabel: string | null;
  linkType: PromotionLinkType;
  linkProductId: string | null;
  linkCategoryId: string | null;
  linkDiscountId: string | null;
  externalUrl: string | null;
  placement: PromotionPlacement;
  sortOrder: number;
  startsAt: Date;
  endsAt: Date | null;
  enabled: boolean;
  status: PromotionStatus;
  createdAt: Date;
  updatedAt: Date;
};

function toRow(p: PromotionRowDb, now = new Date()): PromotionRow {
  return {
    id: p.id,
    name: p.name,
    title: p.title,
    subtitle: p.subtitle,
    imageUrl: p.imageUrl,
    ctaLabel: p.ctaLabel,
    linkType: p.linkType as PromotionLinkType,
    linkProductId: p.linkProductId,
    linkCategoryId: p.linkCategoryId,
    linkDiscountId: p.linkDiscountId,
    externalUrl: p.externalUrl,
    placement: p.placement as PromotionPlacement,
    sortOrder: p.sortOrder,
    startsAt: p.startsAt,
    endsAt: p.endsAt,
    enabled: p.enabled,
    status: promotionStatus(p, now),
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
  };
}

export function isOwnUploadUrl(value: string): boolean {
  if (value.startsWith('/uploads/')) return true;
  const base = getR2PublicBaseUrl();
  if (base && value.startsWith(base + '/uploads/')) return true;
  try {
    const u = new URL(value);
    const p = u.pathname || '';
    if (base) {
      const b = new URL(base);
      if (u.origin === b.origin && p.startsWith('/uploads/')) return true;
    }
    // Allow same-host absolute upload URLs (local dev / proxied).
    if (p.startsWith('/uploads/')) return true;
  } catch {
    return false;
  }
  return false;
}

export function sanitizeExternalUrl(value: string): string | null {
  try {
    const u = new URL(value);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    return u.toString();
  } catch {
    return null;
  }
}

export type PromotionInput = {
  name: string;
  title: string;
  subtitle: string | null;
  imageUrl: string | null;
  ctaLabel: string | null;
  linkType: PromotionLinkType;
  linkProductId: string | null;
  linkCategoryId: string | null;
  linkDiscountId: string | null;
  externalUrl: string | null;
  placement: PromotionPlacement;
  sortOrder: number;
  startsAt: Date;
  endsAt: Date | null;
  enabled: boolean;
};

export type PromotionInputError = { field: string; message: string };
export type ParsePromotionResult =
  | { ok: true; input: PromotionInput }
  | { ok: false; errors: PromotionInputError[] };

function asTrimmedString(v: unknown): string {
  return typeof v === 'string' ? v.trim() : '';
}
function asOptionalString(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  return t ? t : null;
}

export async function countActivePromotions(businessId: string, excludeId?: string, now = new Date()): Promise<number> {
  const rows = await prisma.storePromotion.findMany({
    where: { businessId, enabled: true, ...(excludeId ? { id: { not: excludeId } } : {}) },
    select: { enabled: true, startsAt: true, endsAt: true },
  });
  return rows.filter((r) => promotionStatus(r, now) === 'active').length;
}

export async function parsePromotionInput(
  businessId: string,
  body: Record<string, unknown>,
  existingId?: string,
): Promise<ParsePromotionResult> {
  const errors: PromotionInputError[] = [];
  const name = asTrimmedString(body.name);
  const title = asTrimmedString(body.title);
  if (!name) errors.push({ field: 'name', message: 'Name is required' });
  if (!title) errors.push({ field: 'title', message: 'Title is required' });
  if (name.length > 120) errors.push({ field: 'name', message: 'Name is too long' });
  if (title.length > 160) errors.push({ field: 'title', message: 'Title is too long' });

  const subtitle = asOptionalString(body.subtitle);
  const ctaLabel = asOptionalString(body.ctaLabel);
  if (subtitle && subtitle.length > 240) errors.push({ field: 'subtitle', message: 'Subtitle is too long' });
  if (ctaLabel && ctaLabel.length > 60) errors.push({ field: 'ctaLabel', message: 'CTA label is too long' });

  const placement = body.placement;
  if (placement !== 'home_strip' && placement !== 'home_mid') {
    errors.push({ field: 'placement', message: "Placement must be 'home_strip' or 'home_mid'" });
  }

  const linkType = body.linkType;
  if (!PROMOTION_LINK_TYPES.includes(linkType as PromotionLinkType)) {
    errors.push({ field: 'linkType', message: 'Invalid link type' });
  }

  const sortOrderRaw = body.sortOrder;
  const sortOrder = sortOrderRaw === undefined || sortOrderRaw === null || sortOrderRaw === ''
    ? 0
    : Number(sortOrderRaw);
  if (!Number.isInteger(sortOrder) || sortOrder < -1000 || sortOrder > 10000) {
    errors.push({ field: 'sortOrder', message: 'Sort order must be an integer' });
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

  const imageUrlRaw = asOptionalString(body.imageUrl);
  let imageUrl: string | null = null;
  if (imageUrlRaw) {
    if (!isOwnUploadUrl(imageUrlRaw)) {
      errors.push({ field: 'imageUrl', message: 'Image must be an uploaded store image' });
    } else {
      imageUrl = imageUrlRaw;
    }
  }

  const externalUrlRaw = asOptionalString(body.externalUrl);
  let externalUrl: string | null = null;
  if (linkType === 'external_url') {
    if (!externalUrlRaw) {
      errors.push({ field: 'externalUrl', message: 'External URL is required' });
    } else {
      const safe = sanitizeExternalUrl(externalUrlRaw);
      if (!safe) errors.push({ field: 'externalUrl', message: 'External URL must be a valid http/https URL' });
      else externalUrl = safe;
    }
  }

  const linkProductId = linkType === 'product' ? asOptionalString(body.linkProductId) : null;
  const linkCategoryId = linkType === 'category' ? asOptionalString(body.linkCategoryId) : null;
  const linkDiscountId = linkType === 'discount' ? asOptionalString(body.linkDiscountId) : null;

  if (linkType === 'product' && !linkProductId) errors.push({ field: 'linkProductId', message: 'Select a product' });
  if (linkType === 'category' && !linkCategoryId) errors.push({ field: 'linkCategoryId', message: 'Select a category' });
  if (linkType === 'discount' && !linkDiscountId) errors.push({ field: 'linkDiscountId', message: 'Select a discount' });

  if (linkType === 'product' && linkProductId) {
    const owned = await prisma.product.count({ where: { id: linkProductId, businessId } });
    if (owned !== 1) errors.push({ field: 'linkProductId', message: 'Product does not belong to this business' });
  }
  if (linkType === 'category' && linkCategoryId) {
    const owned = await prisma.category.count({ where: { id: linkCategoryId, businessId } });
    if (owned !== 1) errors.push({ field: 'linkCategoryId', message: 'Category does not belong to this business' });
  }
  if (linkType === 'discount' && linkDiscountId) {
    const owned = await prisma.storeDiscount.count({ where: { id: linkDiscountId, businessId } });
    if (owned !== 1) errors.push({ field: 'linkDiscountId', message: 'Discount does not belong to this business' });
  }

  if (errors.length === 0) {
    const candidate = { enabled, startsAt, endsAt };
    if (promotionStatus(candidate) === 'active') {
      const activeCount = await countActivePromotions(businessId, existingId);
      if (activeCount >= MAX_ACTIVE_PROMOTIONS) {
        errors.push({ field: 'enabled', message: `Maximum ${MAX_ACTIVE_PROMOTIONS} active promotions allowed` });
      }
    }
  }

  if (errors.length > 0) return { ok: false, errors };

  return {
    ok: true,
    input: {
      name,
      title,
      subtitle,
      imageUrl,
      ctaLabel,
      linkType: linkType as PromotionLinkType,
      linkProductId,
      linkCategoryId,
      linkDiscountId,
      externalUrl,
      placement: placement as PromotionPlacement,
      sortOrder,
      startsAt,
      endsAt,
      enabled,
    },
  };
}

export async function listPromotions(businessId: string): Promise<PromotionRow[]> {
  const rows = await prisma.storePromotion.findMany({
    where: { businessId },
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }],
  });
  const now = new Date();
  return rows.map((r) => toRow(r, now));
}

export async function getPromotion(businessId: string, id: string): Promise<PromotionRow | null> {
  const row = await prisma.storePromotion.findFirst({ where: { id, businessId } });
  return row ? toRow(row) : null;
}

export async function createPromotion(businessId: string, input: PromotionInput): Promise<PromotionRow> {
  const row = await prisma.storePromotion.create({ data: { businessId, ...input } });
  return toRow(row);
}

export async function updatePromotion(businessId: string, id: string, input: PromotionInput): Promise<PromotionRow | null> {
  const existing = await prisma.storePromotion.findFirst({ where: { id, businessId }, select: { id: true } });
  if (!existing) return null;
  const row = await prisma.storePromotion.update({ where: { id }, data: { ...input } });
  return toRow(row);
}

export async function deletePromotion(businessId: string, id: string): Promise<boolean> {
  const existing = await prisma.storePromotion.findFirst({ where: { id, businessId }, select: { id: true } });
  if (!existing) return false;
  await prisma.storePromotion.delete({ where: { id } });
  return true;
}

export type StorefrontPromotion = {
  id: string;
  title: string;
  subtitle: string | null;
  imageUrl: string | null;
  ctaLabel: string | null;
  href: string | null;
  external: boolean;
  placement: PromotionPlacement;
};

export async function listActivePromotionsForStorefront(
  businessId: string,
  businessSlug: string,
  now = new Date(),
): Promise<StorefrontPromotion[]> {
  if (!(await canUseFeature(businessId, 'promotions'))) return [];
  const rows = await prisma.storePromotion.findMany({
    where: {
      businessId,
      enabled: true,
      startsAt: { lte: now },
      OR: [{ endsAt: null }, { endsAt: { gte: now } }],
      placement: { in: PROMOTION_PLACEMENTS },
    },
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }],
    include: {
      linkProduct: { select: { slug: true, businessId: true, status: true } },
      linkCategory: { select: { id: true, businessId: true } },
      linkDiscount: { select: { id: true, businessId: true } },
    },
  });

  return rows.flatMap((p) => {
    let href: string | null = null;
    let external = false;
    if (p.linkType === 'product' && p.linkProduct && p.linkProduct.businessId === businessId && p.linkProduct.status === 'active') {
      href = `/${businessSlug}/products/${p.linkProduct.slug}`;
    } else if (p.linkType === 'category' && p.linkCategory && p.linkCategory.businessId === businessId) {
      href = `/${businessSlug}/products?category=${encodeURIComponent(p.linkCategory.id)}`;
    } else if (p.linkType === 'discount' && p.linkDiscount && p.linkDiscount.businessId === businessId) {
      href = `/${businessSlug}/products`;
    } else if (p.linkType === 'external_url' && p.externalUrl) {
      const safe = sanitizeExternalUrl(p.externalUrl);
      if (safe) { href = safe; external = true; }
    } else if (p.linkType === 'none') {
      href = null;
    }
    return [{
      id: p.id,
      title: p.title,
      subtitle: p.subtitle,
      imageUrl: p.imageUrl && isOwnUploadUrl(p.imageUrl) ? p.imageUrl : null,
      ctaLabel: p.ctaLabel,
      href,
      external,
      placement: p.placement as PromotionPlacement,
    }];
  });
}

export async function listPromotionTargets(businessId: string): Promise<{
  products: { id: string; name: string }[];
  categories: { id: string; name: string }[];
  discounts: { id: string; name: string }[];
}> {
  const [products, categories, discounts] = await Promise.all([
    prisma.product.findMany({ where: { businessId, status: 'active' }, orderBy: { name: 'asc' }, select: { id: true, name: true } }),
    prisma.category.findMany({ where: { businessId }, orderBy: { name: 'asc' }, select: { id: true, name: true } }),
    prisma.storeDiscount.findMany({ where: { businessId }, orderBy: { createdAt: 'desc' }, select: { id: true, name: true } }),
  ]);
  return { products, categories, discounts };
}
