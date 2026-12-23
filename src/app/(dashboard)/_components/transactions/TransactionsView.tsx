// Shared transactions view ??" rendered by both /payments/transactions and
// /sales/transactions so there is exactly one table implementation. Server
// component: the page passes in the already tenant-scoped rows.

import Link from 'next/link';
import { formatPrice } from '@/lib/format';
import type { TransactionRow } from '@/lib/transactions';

const TX_STATUS_LABELS: Record<string, string> = {
  initiated: 'Initiated',
  pending: 'Pending',
  success: 'Success',
  failed: 'Failed',
};

function statusStyle(status: string): { background: string; color: string } {
  if (status === 'success') return { background: '#d1fae5', color: '#065f46' };
  if (status === 'failed') return { background: '#fee2e2', color: '#991b1b' };
  return { background: '#fef3c7', color: '#92400e' };
}

export default function TransactionsView({ transactions }: { transactions: TransactionRow[] }) {
  return (
    <div>
      <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--color-text)]">Transactions</h1>
          <p className="mt-1 max-w-xl text-sm text-[var(--color-text-muted)]">
            Payments initiated through connected gateways and manual confirmations, newest first.
          </p>
        </div>
      </div>

      {transactions.length === 0 && (
        <div className="mt-6 rounded-lg border border-dashed border-[var(--color-border)] bg-white p-10 text-center">
          <p className="text-sm font-medium text-[var(--color-text)]">No transactions yet</p>
            <p className="mt-1 text-sm text-[var(--color-text-muted)]">
              Once customers check out &mdash; online or via transfer &mdash; the payment records will appear here.
            </p>
        </div>
      )}

      {transactions.length > 0 && (
        <div className="mt-6 overflow-x-auto rounded-lg border border-[var(--color-border)] bg-white">
          <table className="min-w-full text-sm">
            <thead>
              <tr className="border-b border-[var(--color-border)] text-left text-xs uppercase tracking-wide text-[var(--color-text-muted)]">
                <th className="px-4 py-3">Reference</th>
                <th className="px-4 py-3">Order</th>
                <th className="px-4 py-3">Provider</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Amount</th>
                <th className="px-4 py-3 text-right">Date</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--color-border)]">
              {transactions.map((tx) => {
                const orderHref = tx.orderId ? `/sales/orders/${tx.orderId}` : null;
                return (
                  <tr key={tx.id} className="hover:bg-[var(--color-muted)]/5">
                    <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-[var(--color-text)]">
                      {orderHref ? (
                        <Link href={orderHref} className="hover:text-[var(--color-primary)] hover:underline">
                          {tx.providerRef ?? '-'}
                        </Link>
                      ) : (
                        tx.providerRef ?? '-'
                      )}
                    </td>
                    <td className="px-4 py-3 text-[var(--color-text)]">
                      {orderHref && tx.orderNumber ? (
                        <Link href={orderHref} className="font-medium hover:text-[var(--color-primary)] hover:underline">
                          #{tx.orderNumber}
                        </Link>
                      ) : tx.orderNumber ? (
                        `#${tx.orderNumber}`
                      ) : (
                        '-'
                      )}
                    </td>
                    <td className="px-4 py-3 text-[var(--color-text)]">{tx.provider}</td>
                    <td className="px-4 py-3">
                      <span
                        className="inline-block rounded-full px-2 py-0.5 text-xs font-semibold"
                        style={statusStyle(tx.status)}
                      >
                        {TX_STATUS_LABELS[tx.status] ?? tx.status}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right font-medium text-[var(--color-text)]">
                      {tx.amount ? formatPrice(tx.amount) : '-'}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right text-[var(--color-text-muted)]">
                      {tx.createdAt.toLocaleString('en-NG')}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}