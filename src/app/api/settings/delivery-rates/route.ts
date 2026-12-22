import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { jsonOk, authErrors, jsonError } from '@/lib/http';
import { requireAuthHandler } from '@/lib/withTenant';
import { requireAuth } from '@/lib/tenant';
import { writeAuditLog } from '@/lib/audit';
import { DEFAULT_DELIVERY_METHODS } from '@/lib/order';
import { NIGERIA_STATE_CODES, getStateName, normalizeStateCode, type DeliveryMode } from '@/lib/delivery';

function canWrite(ctx: { businessRole?: string; permissions: string[] }) {
  return ctx.businessRole === 'Owner' || ctx.permissions.includes('settings.write');
}

function canRead(ctx: { businessRole?: string; permissions: string[] }) {
  return ctx.businessRole === 'Owner' || ctx.permissions.includes('settings.read');
}

export const GET = requireAuthHandler(async () => {
  const ctx = requireAuth();
  if (!ctx.businessId || !canRead(ctx)) return authErrors.forbidden();

  const [biz, zones] = await Promise.all([
    prisma.business.findUnique({ where: { id: ctx.businessId }, select: { deliveryConfig: true } }),
    prisma.deliveryZone.findMany({
      where: { businessId: ctx.businessId },
      include: { rates: true },
      orderBy: { name: 'asc' },
    }),
  ]);
  if (!biz) return authErrors.notFound('Business not found');

  const config = (biz.deliveryConfig && typeof biz.deliveryConfig === 'object' ? biz.deliveryConfig : {}) as Record<string, unknown>;
  const mode: DeliveryMode = config.mode === 'per_state' ? 'per_state' : 'flat';
  const defaultFee = typeof config.defaultDeliveryFee === 'number' && Number.isFinite(config.defaultDeliveryFee) ? config.defaultDeliveryFee : null;

  return jsonOk({
    mode,
    defaultFee,
    methods: DEFAULT_DELIVERY_METHODS.filter((m) => m.id !== 'pickup').map((m) => ({ id: m.id, name: m.name })),
    zones: zones.map((z) => ({
      id: z.id,
      stateCode: z.stateCode,
      name: z.name,
      isActive: z.isActive,
      rates: z.rates.map((r) => ({
        id: r.id,
        methodId: r.methodId,
        methodName: r.methodName,
        fee: Number(r.fee),
        minDays: r.minDays,
        maxDays: r.maxDays,
        isActive: r.isActive,
      })),
    })),
  });
});

export const PUT = requireAuthHandler(async (request: NextRequest) => {
  const ctx = requireAuth();
  if (!ctx.businessId || !canWrite(ctx)) return authErrors.forbidden();

  let body: Record<string, unknown>;
  try { body = await request.json(); }
  catch { return authErrors.badRequest('Invalid JSON body'); }

  const mode: DeliveryMode = body.mode === 'per_state' ? 'per_state' : 'flat';
  const defaultFeeRaw = body.defaultFee;
  const defaultFee = defaultFeeRaw === null || defaultFeeRaw === undefined || defaultFeeRaw === ''
    ? null
    : Number(defaultFeeRaw);
  if (defaultFee !== null && (!Number.isFinite(defaultFee) || defaultFee < 0)) {
    return jsonError('Default fee must be a non-negative number', 422);
  }

  const zonesIn = Array.isArray(body.zones) ? body.zones : [];
  const seen = new Set<string>();
  const normalizedZones: { stateCode: string; name: string; isActive: boolean; rates: { methodId: string; methodName: string; fee: number; minDays: number | null; maxDays: number | null; isActive: boolean }[] }[] = [];

  for (const z of zonesIn) {
    const stateCode = normalizeStateCode((z as { stateCode?: unknown })?.stateCode);
    if (!stateCode || !NIGERIA_STATE_CODES.has(stateCode)) return jsonError('Invalid state code', 422);
    if (seen.has(stateCode)) return jsonError(`Duplicate state ${stateCode}`, 422);
    seen.add(stateCode);
    const isActive = (z as { isActive?: unknown })?.isActive !== false;
    const ratesIn = Array.isArray((z as { rates?: unknown })?.rates) ? ((z as { rates: unknown[] }).rates) : [];
    const rates = [] as { methodId: string; methodName: string; fee: number; minDays: number | null; maxDays: number | null; isActive: boolean }[];
    const seenMethod = new Set<string>();
    for (const r of ratesIn) {
      const methodId = String((r as { methodId?: unknown })?.methodId ?? '').trim();
      if (methodId !== 'standard' && methodId !== 'express') return jsonError('Invalid delivery method', 422);
      if (seenMethod.has(methodId)) return jsonError(`Duplicate method for ${stateCode}`, 422);
      seenMethod.add(methodId);
      const fee = Number((r as { fee?: unknown })?.fee ?? 0);
      if (!Number.isFinite(fee) || fee < 0) return jsonError('Fee must be a non-negative number', 422);
      const minDaysRaw = (r as { minDays?: unknown })?.minDays;
      const maxDaysRaw = (r as { maxDays?: unknown })?.maxDays;
      const minDays = minDaysRaw === null || minDaysRaw === undefined || minDaysRaw === '' ? null : Number(minDaysRaw);
      const maxDays = maxDaysRaw === null || maxDaysRaw === undefined || maxDaysRaw === '' ? null : Number(maxDaysRaw);
      if ((minDays !== null && (!Number.isInteger(minDays) || minDays < 0)) || (maxDays !== null && (!Number.isInteger(maxDays) || maxDays < 0))) {
        return jsonError('Delivery ETA days must be non-negative integers', 422);
      }
      if (minDays !== null && maxDays !== null && minDays > maxDays) return jsonError('minDays cannot exceed maxDays', 422);
      rates.push({
        methodId,
        methodName: methodId === 'express' ? 'Express Delivery' : 'Standard Delivery',
        fee,
        minDays,
        maxDays,
        isActive: (r as { isActive?: unknown })?.isActive !== false,
      });
    }
    normalizedZones.push({ stateCode, name: getStateName(stateCode) ?? stateCode, isActive, rates });
  }

  const biz = await prisma.business.findUnique({ where: { id: ctx.businessId }, select: { deliveryConfig: true } });
  if (!biz) return authErrors.notFound('Business not found');
  const prevConfig = (biz.deliveryConfig && typeof biz.deliveryConfig === 'object' ? biz.deliveryConfig : {}) as Record<string, unknown>;
  const nextConfig = { ...prevConfig, mode, defaultDeliveryFee: defaultFee };

  await prisma.$transaction(async (tx) => {
    await tx.business.update({ where: { id: ctx.businessId! }, data: { deliveryConfig: nextConfig } });

    const existing = await tx.deliveryZone.findMany({ where: { businessId: ctx.businessId! }, select: { id: true, stateCode: true } });
    const existingByCode = new Map(existing.map((z) => [z.stateCode, z.id]));
    const keepCodes = new Set(normalizedZones.map((z) => z.stateCode));

    for (const code of existingByCode.keys()) {
      if (!keepCodes.has(code)) {
        await tx.deliveryZone.delete({ where: { id: existingByCode.get(code)! } });
      }
    }

    for (const z of normalizedZones) {
      const zone = await tx.deliveryZone.upsert({
        where: { businessId_stateCode: { businessId: ctx.businessId!, stateCode: z.stateCode } },
        update: { name: z.name, isActive: z.isActive, countryCode: 'NG' },
        create: { businessId: ctx.businessId!, stateCode: z.stateCode, name: z.name, isActive: z.isActive, countryCode: 'NG' },
        select: { id: true },
      });
      const existingRates = await tx.deliveryRate.findMany({ where: { zoneId: zone.id }, select: { id: true, methodId: true } });
      const keepMethods = new Set(z.rates.map((r) => r.methodId));
      for (const r of existingRates) {
        if (!keepMethods.has(r.methodId)) await tx.deliveryRate.delete({ where: { id: r.id } });
      }
      for (const r of z.rates) {
        await tx.deliveryRate.upsert({
          where: { zoneId_methodId: { zoneId: zone.id, methodId: r.methodId } },
          update: { businessId: ctx.businessId!, methodName: r.methodName, fee: r.fee, minDays: r.minDays, maxDays: r.maxDays, isActive: r.isActive },
          create: { businessId: ctx.businessId!, zoneId: zone.id, methodId: r.methodId, methodName: r.methodName, fee: r.fee, minDays: r.minDays, maxDays: r.maxDays, isActive: r.isActive },
        });
      }
    }
  });

  await writeAuditLog({
    actorUserId: ctx.userId,
    businessId: ctx.businessId,
    action: 'delivery_rates.update',
    target: ctx.businessId,
    metadata: { mode, defaultFee, zoneCount: normalizedZones.length },
  });

  return jsonOk({ ok: true, mode, defaultFee, zoneCount: normalizedZones.length });
});
