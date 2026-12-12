// SHOPORA — /api/customers
//   GET — the derived customer directory for the current business, with search,
//   sort and pagination. Requires `customers.read` (403 otherwise).
//
// Customers are projected from orders (no Customer table yet); every query is
// scoped to the verified session's businessId, so a business can never read
// another tenant's customers.

import { NextRequest } from 'next/server';
import { jsonOk, authErrors } from '@/lib/http';
import { requireAuth, requirePermission } from '@/lib/tenant';
import { requireAuthHandler } from '@/lib/withTenant';
import { listCustomers } from '@/lib/customers';

export const dynamic = 'force-dynamic';

export const GET = requireAuthHandler(async (request: NextRequest) => {
  requirePermission('customers.read');
  const ctx = requireAuth();
  if (!ctx.businessId) return authErrors.forbidden();

  const params = request.nextUrl.searchParams;
  const rawPageSize = params.get('pageSize');

  const result = await listCustomers({
    businessId: ctx.businessId,
    search: params.get('q') ?? undefined,
    sort: params.get('sort') ?? undefined,
    page: params.get('page') ?? undefined,
    pageSize: rawPageSize ? parseInt(rawPageSize, 10) : undefined,
  });

  return jsonOk({
    customers: result.rows.map((c) => ({
      ref: c.ref,
      name: c.name,
      email: c.email,
      phone: c.phone,
      orderCount: c.orderCount,
      totalSpent: c.totalSpent,
      lastOrderAt: c.lastOrderAt,
    })),
    total: result.total,
    page: result.page,
    pageSize: result.pageSize,
    sort: result.sort,
    search: result.search,
  });
});
