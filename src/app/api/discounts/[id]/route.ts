// SHOPORA — /api/discounts/[id]
//   GET    — fetch a single store discount
//   PATCH  — update a store discount (also used to toggle `enabled`)
//   DELETE — delete a store discount
//
// Owner-only (`marketing.manage`), tenant-scoped by businessId.

import { NextRequest } from 'next/server';
import { jsonOk, jsonNoContent, jsonValidationErrors, authErrors } from '@/lib/http';
import { requireAuth, requirePermission } from '@/lib/tenant';
import { requireAuthHandler } from '@/lib/withTenant';
import { canUseFeature } from '@/lib/features';
import {
  getDiscount,
  updateDiscount,
  deleteDiscount,
  parseDiscountInput,
} from '@/lib/discounts';

type Ctx = { params: Promise<{ id: string }> };

export const GET = requireAuthHandler(async (_request: NextRequest, context: unknown) => {
  const ctx = requireAuth();
  if (!ctx.businessId) return authErrors.forbidden();
  const { id } = await (context as Ctx).params;

  const row = await getDiscount(ctx.businessId, id);
  if (!row) return authErrors.notFound('Discount not found');
  return jsonOk(row);
});

export const PATCH = requireAuthHandler(async (request: NextRequest, context: unknown) => {
  requirePermission('marketing.manage');
  const ctx = requireAuth();
  if (!ctx.businessId) return authErrors.forbidden();
  const { id } = await (context as Ctx).params;

  if (!(await canUseFeature(ctx.businessId, 'discounts_coupons'))) {
    return authErrors.forbidden();
  }

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return authErrors.badRequest('Invalid JSON body');
  }

  // Merge onto the existing row so a partial PATCH (e.g. { enabled:false })
  // still validates the full record.
  const existing = await getDiscount(ctx.businessId, id);
  if (!existing) return authErrors.notFound('Discount not found');

  const merged: Record<string, unknown> = {
    name: existing.name,
    type: existing.type,
    value: existing.value,
    scope: existing.scope,
    startsAt: existing.startsAt,
    endsAt: existing.endsAt,
    enabled: existing.enabled,
    productIds: existing.productIds,
    categoryIds: existing.categoryIds,
    ...body,
  };

  const parsed = await parseDiscountInput(ctx.businessId, merged);
  if (!parsed.ok) return jsonValidationErrors(parsed.errors);

  const updated = await updateDiscount(ctx.businessId, id, parsed.input);
  if (!updated) return authErrors.notFound('Discount not found');
  return jsonOk(updated);
});

export const DELETE = requireAuthHandler(async (_request: NextRequest, context: unknown) => {
  requirePermission('marketing.manage');
  const ctx = requireAuth();
  if (!ctx.businessId) return authErrors.forbidden();
  const { id } = await (context as Ctx).params;

  const ok = await deleteDiscount(ctx.businessId, id);
  if (!ok) return authErrors.notFound('Discount not found');
  return jsonNoContent();
});
