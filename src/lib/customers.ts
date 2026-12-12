// SHOPORA customer directory — DERIVED from orders (Phase C1).
//
// Checkout is guest-only today (Phase 7): an Order carries the customer's
// name, email, phone and a delivery address, and `userId` is practically always
// null. There is deliberately NO Customer table yet — a real customer-accounts
// model (logins, Google sign-in, notifications) ships as a separate later
// feature, and a half-built table now would collide with it.
//
// So "a customer" here is a PROJECTION: the set of orders in one business that
// share a case-insensitively normalised email. Every query is scoped to the
// verified session's `businessId` (passed in, never trusted from a client), so
// the same email ordering from two different businesses is two different
// customers with independent counts and totals.
//
// ⚠️ Definition of "paid": an order is paid when `paidAt IS NOT NULL` (set by
// the Paystack webhook or a manual dashboard confirmation, Phase 8). Total
// spent sums paid orders only — unpaid/pending orders never inflate it.

import prisma from '@/lib/prisma';
import { Prisma } from '@prisma/client';
import type { DeliveryAddress } from '@/lib/order';

export const CUSTOMERS_PAGE_SIZE = 20;
export const CUSTOMERS_MAX_PAGE_SIZE = 100;

export type CustomerSort = 'recent' | 'orders' | 'spend';

export const CUSTOMER_SORTS: { value: CustomerSort; label: string }[] = [
  { value: 'recent', label: 'Most recent' },
  { value: 'orders', label: 'Most orders' },
  { value: 'spend', label: 'Highest spend' },
];

export type CustomerListRow = {
  ref: string;
  name: string;
  email: string;
  phone: string | null;
  orderCount: number;
  totalSpent: number;
  lastOrderAt: Date;
};

export type CustomerListResult = {
  rows: CustomerListRow[];
  total: number;
  page: number;
  pageSize: number;
  search: string;
  sort: CustomerSort;
};

export type CustomerOrderSummary = {
  id: string;
  orderNumber: string;
  status: string;
  total: number;
  createdAt: Date;
  paid: boolean;
};

export type CustomerDetail = {
  ref: string;
  name: string;
  email: string;
  phone: string | null;
  address: DeliveryAddress | null;
  orderCount: number;
  paidOrderCount: number;
  totalSpent: number;
  firstOrderAt: Date;
  lastOrderAt: Date;
  orders: CustomerOrderSummary[];
};

/** Lowercase + trim. The single normalisation rule for customer identity. */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/** Opaque, stable, URL-safe id derived from the normalised email (not the raw email). */
export function encodeCustomerRef(email: string): string {
  return Buffer.from(normalizeEmail(email), 'utf8').toString('base64url');
}

/** Reverse of encodeCustomerRef; null when the ref is malformed or not an email. */
export function decodeCustomerRef(ref: string): string | null {
  if (!ref) return null;
  try {
    const decoded = Buffer.from(ref, 'base64url').toString('utf8');
    if (!decoded || decoded.indexOf('@') === -1) return null;
    return normalizeEmail(decoded);
  } catch {
    return null;
  }
}

export function parseCustomerSort(raw: string | undefined): CustomerSort {
  return raw === 'orders' || raw === 'spend' ? raw : 'recent';
}

export function parsePage(raw: string | undefined): number {
  const n = parseInt(raw ?? '1', 10);
  return Number.isFinite(n) && n > 0 ? n : 1;
}

/**
 * The per-email projection shared by the list + count queries.
 *   latest — contact details from each customer's most recent order.
 *   stats  — order count, paid-only lifetime spend, last order date.
 */
function customerProjection(businessId: string): Prisma.Sql {
  return Prisma.sql`
    WITH latest AS (
      SELECT DISTINCT ON (LOWER("customerEmail"))
        LOWER("customerEmail") AS email,
        "customerName" AS name,
        "customerPhone" AS phone,
        "createdAt" AS last_order_at
      FROM "Order"
      WHERE "businessId" = ${businessId}
      ORDER BY LOWER("customerEmail"), "createdAt" DESC
    ),
    stats AS (
      SELECT
        LOWER("customerEmail") AS email,
        COUNT(*)::int AS order_count,
        COALESCE(SUM(CASE WHEN "paidAt" IS NOT NULL THEN "total" ELSE 0 END), 0)::float8 AS total_spent,
        MAX("createdAt") AS last_order_at
      FROM "Order"
      WHERE "businessId" = ${businessId}
      GROUP BY LOWER("customerEmail")
    )
  `;
}

function searchFragment(search: string): Prisma.Sql {
  const s = search.trim();
  if (!s) return Prisma.empty;
  const like = `%${s}%`;
  return Prisma.sql`WHERE (l.name ILIKE ${like} OR l.email ILIKE ${like} OR COALESCE(l.phone, '') ILIKE ${like})`;
}

function orderByFragment(sort: CustomerSort): Prisma.Sql {
  switch (sort) {
    case 'orders':
      return Prisma.sql`ORDER BY s.order_count DESC, s.last_order_at DESC`;
    case 'spend':
      return Prisma.sql`ORDER BY s.total_spent DESC, s.last_order_at DESC`;
    default:
      return Prisma.sql`ORDER BY s.last_order_at DESC`;
  }
}

/** Paged, searchable, sortable customer list. Tenant-scoped by businessId. */
export async function listCustomers(opts: {
  businessId: string;
  search?: string;
  sort?: string;
  page?: number | string;
  pageSize?: number;
}): Promise<CustomerListResult> {
  const { businessId } = opts;
  const search = (opts.search ?? '').trim();
  const sort = parseCustomerSort(opts.sort);
  const page = parsePage(typeof opts.page === 'string' ? opts.page : String(opts.page ?? 1));
  const pageSize = Math.min(
    Math.max(1, opts.pageSize ?? CUSTOMERS_PAGE_SIZE),
    CUSTOMERS_MAX_PAGE_SIZE,
  );
  const offset = (page - 1) * pageSize;

  const projection = customerProjection(businessId);
  const where = searchFragment(search);
  const orderBy = orderByFragment(sort);

  const rows = await prisma.$queryRaw<
    { email: string; name: string; phone: string | null; order_count: number; total_spent: number; last_order_at: Date }[]
  >(Prisma.sql`
    ${projection}
    SELECT l.email, l.name, l.phone, s.order_count, s.total_spent, s.last_order_at
    FROM latest l
    JOIN stats s ON s.email = l.email
    ${where}
    ${orderBy}
    LIMIT ${pageSize} OFFSET ${offset}
  `);

  const countRows = await prisma.$queryRaw<{ count: number }[]>(Prisma.sql`
    ${projection}
    SELECT COUNT(*)::int AS count
    FROM latest l
    JOIN stats s ON s.email = l.email
    ${where}
  `);

  return {
    rows: rows.map((r) => ({
      ref: encodeCustomerRef(r.email),
      name: r.name,
      email: r.email,
      phone: r.phone,
      orderCount: Number(r.order_count),
      totalSpent: Number(r.total_spent),
      lastOrderAt: r.last_order_at,
    })),
    total: countRows[0]?.count ?? 0,
    page,
    pageSize,
    search,
    sort,
  };
}

/** Distinct-customer count for one business (drives the dashboard metric). */
export async function countDistinctCustomers(businessId: string): Promise<number> {
  const rows = await prisma.$queryRaw<{ count: number }[]>(Prisma.sql`
    SELECT COUNT(DISTINCT LOWER("customerEmail"))::int AS count
    FROM "Order"
    WHERE "businessId" = ${businessId}
  `);
  return rows[0]?.count ?? 0;
}

/** Full customer profile + order history, scoped by businessId. */
export async function getCustomerDetail(
  businessId: string,
  rawRef: string,
): Promise<CustomerDetail | null> {
  const email = decodeCustomerRef(rawRef);
  if (!email) return null;

  const orders = await prisma.order.findMany({
    where: { businessId, customerEmail: { equals: email, mode: 'insensitive' } },
    orderBy: { createdAt: 'desc' },
    select: {
      id: true,
      orderNumber: true,
      status: true,
      total: true,
      paidAt: true,
      createdAt: true,
      customerName: true,
      customerPhone: true,
      deliveryAddress: true,
    },
  });
  if (orders.length === 0) return null;

  const latest = orders[0];
  const addressOrder = orders.find((o) => o.deliveryAddress != null);
  const paidOrders = orders.filter((o) => o.paidAt != null);
  const totalSpent = paidOrders.reduce((sum, o) => sum + Number(o.total), 0);

  return {
    ref: encodeCustomerRef(email),
    name: latest.customerName,
    email,
    phone: latest.customerPhone,
    address: (addressOrder?.deliveryAddress as DeliveryAddress | null) ?? null,
    orderCount: orders.length,
    paidOrderCount: paidOrders.length,
    totalSpent,
    firstOrderAt: orders[orders.length - 1].createdAt,
    lastOrderAt: orders[0].createdAt,
    orders: orders.map((o) => ({
      id: o.id,
      orderNumber: o.orderNumber,
      status: o.status,
      total: Number(o.total),
      createdAt: o.createdAt,
      paid: o.paidAt != null,
    })),
  };
}
