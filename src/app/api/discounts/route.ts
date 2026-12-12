// SHOPORA — /api/discounts
//   GET  — list store discounts (search + status filter)
//   POST — create a store discount
//
// Owner-only (`marketing.manage`). Plan-gated through the single feature
// switch in src/lib/features.ts — never inline a plan check here.

import { NextRequest } from 'next/server';
import { jsonOk, jsonCreated, jsonValidationErrors, authErrors } from '@/lib/http';
import { requireAuth, requirePermission } from '@/lib/tenant';
import { requireAuthHandler } from '@/lib/withTenant';
import { canUseFeature } from '@/lib/features';
import { listDiscounts, createDiscount, parseDiscountInput, type DiscountStatus } from '@/lib/discounts';

const STATUSES: DiscountStatus[] = ['scheduled', 'active', 'expired', 'disabled'];

export const GET = requireAuthHandler(async (request: NextRequest) => {
  requirePermission('marketing.manage');
  const ctx = requireAuth();
  if (!ctx.businessId) return authErrors.forbidden();

  const sp = new URL(request.url).searchParams;
  const statusParam = sp.get('status');
  const status = STATUSES.includes(statusParam as DiscountStatus)
    ? (statusParam as DiscountStatus)
    : 'all';

  const rows = await listDiscounts(ctx.businessId, {
    q: sp.get('q') ?? undefined,
    status,
  });
  return jsonOk(rows);
});

export const POST = requireAuthHandler(async (request: NextRequest) => {
  requirePermission('marketing.manage');
  const ctx = requireAuth();
  if (!ctx.businessId) return authErrors.forbidden();

  if (!(await canUseFeature(ctx.businessId, 'discounts_coupons'))) {
    return authErrors.forbidden();
  }

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return authErrors.badRequest('Invalid JSON body');
  }

  const parsed = await parseDiscountInput(ctx.businessId, body);
  if (!parsed.ok) return jsonValidationErrors(parsed.errors);

  const created = await createDiscount(ctx.businessId, parsed.input);
  return jsonCreated(created);
});
