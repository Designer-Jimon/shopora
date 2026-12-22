import { NextRequest } from 'next/server';
import { jsonOk, jsonNoContent, jsonValidationErrors, authErrors } from '@/lib/http';
import { requireAuth, requirePermission } from '@/lib/tenant';
import { requireAuthHandler } from '@/lib/withTenant';
import { canUseFeature } from '@/lib/features';
import { getPromotion, updatePromotion, deletePromotion, parsePromotionInput } from '@/lib/promotions';
import { writeAuditLog } from '@/lib/audit';

type Ctx = { params: Promise<{ id: string }> };

export const GET = requireAuthHandler(async (_request: NextRequest, context: unknown) => {
  requirePermission('marketing.manage');
  const ctx = requireAuth();
  if (!ctx.businessId) return authErrors.forbidden();
  const { id } = await (context as Ctx).params;

  const row = await getPromotion(ctx.businessId, id);
  if (!row) return authErrors.notFound('Promotion not found');
  return jsonOk(row);
});

export const PATCH = requireAuthHandler(async (request: NextRequest, context: unknown) => {
  requirePermission('marketing.manage');
  const ctx = requireAuth();
  if (!ctx.businessId) return authErrors.forbidden();
  const { id } = await (context as Ctx).params;

  if (!(await canUseFeature(ctx.businessId, 'promotions'))) {
    return authErrors.forbidden();
  }

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return authErrors.badRequest('Invalid JSON body');
  }

  const existing = await getPromotion(ctx.businessId, id);
  if (!existing) return authErrors.notFound('Promotion not found');

  const merged: Record<string, unknown> = {
    name: existing.name,
    title: existing.title,
    subtitle: existing.subtitle,
    imageUrl: existing.imageUrl,
    ctaLabel: existing.ctaLabel,
    linkType: existing.linkType,
    linkProductId: existing.linkProductId,
    linkCategoryId: existing.linkCategoryId,
    linkDiscountId: existing.linkDiscountId,
    externalUrl: existing.externalUrl,
    placement: existing.placement,
    sortOrder: existing.sortOrder,
    startsAt: existing.startsAt,
    endsAt: existing.endsAt,
    enabled: existing.enabled,
    ...body,
  };

  const parsed = await parsePromotionInput(ctx.businessId, merged, id);
  if (!parsed.ok) return jsonValidationErrors(parsed.errors);

  const updated = await updatePromotion(ctx.businessId, id, parsed.input);
  if (!updated) return authErrors.notFound('Promotion not found');
  await writeAuditLog({
    actorUserId: ctx.userId,
    businessId: ctx.businessId,
    action: 'promotion.updated',
    target: id,
    metadata: { name: updated.name, placement: updated.placement, enabled: updated.enabled, linkType: updated.linkType },
  });
  return jsonOk(updated);
});

export const DELETE = requireAuthHandler(async (_request: NextRequest, context: unknown) => {
  requirePermission('marketing.manage');
  const ctx = requireAuth();
  if (!ctx.businessId) return authErrors.forbidden();
  const { id } = await (context as Ctx).params;

  const ok = await deletePromotion(ctx.businessId, id);
  if (!ok) return authErrors.notFound('Promotion not found');
  await writeAuditLog({
    actorUserId: ctx.userId,
    businessId: ctx.businessId,
    action: 'promotion.deleted',
    target: id,
  });
  return jsonNoContent();
});