import { NextRequest } from 'next/server';
import { jsonOk, jsonCreated, jsonValidationErrors, authErrors } from '@/lib/http';
import { requireAuth, requirePermission } from '@/lib/tenant';
import { requireAuthHandler } from '@/lib/withTenant';
import { canUseFeature } from '@/lib/features';
import { listPromotions, createPromotion, parsePromotionInput } from '@/lib/promotions';
import { writeAuditLog } from '@/lib/audit';

export const GET = requireAuthHandler(async () => {
  requirePermission('marketing.manage');
  const ctx = requireAuth();
  if (!ctx.businessId) return authErrors.forbidden();

  const rows = await listPromotions(ctx.businessId);
  return jsonOk(rows);
});

export const POST = requireAuthHandler(async (request: NextRequest) => {
  requirePermission('marketing.manage');
  const ctx = requireAuth();
  if (!ctx.businessId) return authErrors.forbidden();

  if (!(await canUseFeature(ctx.businessId, 'promotions'))) {
    return authErrors.forbidden();
  }

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return authErrors.badRequest('Invalid JSON body');
  }

  const parsed = await parsePromotionInput(ctx.businessId, body);
  if (!parsed.ok) return jsonValidationErrors(parsed.errors);

  const created = await createPromotion(ctx.businessId, parsed.input);
  await writeAuditLog({
    actorUserId: ctx.userId,
    businessId: ctx.businessId,
    action: 'promotion.created',
    target: created.id,
    metadata: { name: created.name, placement: created.placement, linkType: created.linkType },
  });
  return jsonCreated(created);
});
