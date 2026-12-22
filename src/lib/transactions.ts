// SHOPORA transaction history - the single query behind BOTH the
// Payments -> Transactions and Sales -> Transactions dashboard pages, so the two
// nav entries can never drift apart. Tenant-scoped by the verified businessId.

import prisma from '@/lib/prisma';

export type TransactionRow = {
  id: string;
  providerRef: string | null;
  provider: string;
  status: string;
  amount: number;
  createdAt: Date;
  orderId: string | null;
  orderNumber: string | null;
};

export async function getRecentTransactions(
  businessId: string,
  take = 100,
): Promise<TransactionRow[]> {
  const rows = await prisma.transaction.findMany({
    where: { businessId },
    orderBy: { createdAt: 'desc' },
    take,
    include: { order: { select: { id: true, orderNumber: true } } },
  });

  return rows.map((tx) => ({
    id: tx.id,
    providerRef: tx.providerRef,
    provider: tx.provider,
    status: tx.status,
    amount: Number(tx.amount),
    createdAt: tx.createdAt,
    orderId: tx.order?.id ?? tx.orderId ?? null,
    orderNumber: tx.order?.orderNumber ?? null,
  }));
}
