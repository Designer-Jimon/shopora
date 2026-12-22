import { NextRequest } from 'next/server';
import { jsonOk, authErrors } from '@/lib/http';
import { withTenant } from '@/lib/withTenant';
import { resolveCartBusiness } from '@/lib/cart';
import { getDeliveryZonesForBusiness } from '@/lib/order';
import { quoteDelivery } from '@/lib/delivery';

export const GET = withTenant(async (request: NextRequest, ctx) => {
  const { slug } = (ctx as { params?: { slug?: string } }).params ?? {};
  if (!slug) return authErrors.badRequest('Slug required');
  const biz = await resolveCartBusiness(slug);
  if (!biz) return authErrors.notFound('Store not found');

  const methodId = String(request.nextUrl.searchParams.get('method') ?? 'standard');
  const stateCode = request.nextUrl.searchParams.get('state');
  const zones = await getDeliveryZonesForBusiness(biz.id);
  const quote = quoteDelivery({ deliveryConfig: biz.deliveryConfig, zones, methodId, stateCode });
  return jsonOk({ quote });
});
