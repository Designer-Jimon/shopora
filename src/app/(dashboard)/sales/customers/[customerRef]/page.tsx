import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireDashboardAccess } from '@/lib/dashboard';
import { formatPrice } from '@/lib/format';
import { getCustomerDetail } from '@/lib/customers';
import { STATUS_LABELS } from '../../../_components/orders/status';

export const dynamic = 'force-dynamic';

export default async function CustomerDetailPage({
  params,
}: {
  params: Promise<{ customerRef: string }>;
}) {
  const access = await requireDashboardAccess();

  if (!access.permissions.includes('customers.read')) {
    return (
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-[var(--color-text)]">Customer</h1>
        <p className="mt-2 max-w-xl text-sm text-[var(--color-text-muted)]">
          You don&apos;t have permission to view this store&apos;s customers.
        </p>
      </div>
    );
  }

  const { customerRef } = await params;
  const customer = await getCustomerDetail(access.businessId, customerRef);
  if (!customer) notFound();

  return (
    <div>
      <Link
        href="/sales/customers"
        className="text-sm text-[var(--color-text-muted)] hover:text-[var(--color-primary)] hover:underline"
      >
        ← Back to customers
      </Link>

      <div className="mt-3">
        <h1 className="text-2xl font-bold tracking-tight text-[var(--color-text)]">{customer.name}</h1>
        <p className="mt-1 text-sm text-[var(--color-text-muted)]">{customer.email}</p>
      </div>

      {/* Lifetime stats */}
      <div className="mt-6 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <div className="rounded-lg border border-[var(--color-border)] bg-white p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-[var(--color-text-muted)]">Orders</p>
          <p className="mt-1 text-2xl font-bold text-[var(--color-primary)]">{customer.orderCount}</p>
        </div>
        <div className="rounded-lg border border-[var(--color-border)] bg-white p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-[var(--color-text-muted)]">Paid orders</p>
          <p className="mt-1 text-2xl font-bold text-[var(--color-primary)]">{customer.paidOrderCount}</p>
        </div>
        <div className="rounded-lg border border-[var(--color-border)] bg-white p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-[var(--color-text-muted)]">Total spent</p>
          <p className="mt-1 text-2xl font-bold text-[var(--color-primary)]">{formatPrice(customer.totalSpent)}</p>
        </div>
        <div className="rounded-lg border border-[var(--color-border)] bg-white p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-[var(--color-text-muted)]">Last order</p>
          <p className="mt-1 text-2xl font-bold text-[var(--color-primary)]">
            {customer.lastOrderAt.toLocaleDateString('en-NG')}
          </p>
        </div>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <section className="rounded-lg border border-[var(--color-border)] bg-white p-5">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">Contact</h2>
          <dl className="mt-3 space-y-2 text-sm">
            <div>
              <dt className="text-[var(--color-text-muted)]">Name</dt>
              <dd className="font-medium text-[var(--color-text)]">{customer.name}</dd>
            </div>
            <div>
              <dt className="text-[var(--color-text-muted)]">Email</dt>
              <dd>
                <a href={`mailto:${customer.email}`} className="text-[var(--color-primary)] hover:underline">
                  {customer.email}
                </a>
              </dd>
            </div>
            <div>
              <dt className="text-[var(--color-text-muted)]">Phone</dt>
              <dd className="text-[var(--color-text)]">
                {customer.phone ? (
                  <a href={`tel:${customer.phone}`} className="text-[var(--color-primary)] hover:underline">
                    {customer.phone}
                  </a>
                ) : (
                  <span className="text-[var(--color-text-muted)]">Not provided</span>
                )}
              </dd>
            </div>
            <div>
              <dt className="text-[var(--color-text-muted)]">Customer since</dt>
              <dd className="text-[var(--color-text)]">{customer.firstOrderAt.toLocaleDateString('en-NG')}</dd>
            </div>
          </dl>
        </section>

        <section className="rounded-lg border border-[var(--color-border)] bg-white p-5">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">Delivery</h2>
          <dl className="mt-3 space-y-2 text-sm">
            <div>
              <dt className="text-[var(--color-text-muted)]">Delivery address</dt>
              {customer.address ? (
                <dd className="whitespace-pre-line text-[var(--color-text)]">
                  {customer.address.address}
                  {customer.address.landmark ? `\n${customer.address.landmark}` : ''}
                  {'\n'}
                  {[customer.address.city, customer.address.state].filter(Boolean).join(', ')}
                </dd>
              ) : (
                <dd className="text-[var(--color-text-muted)]">No delivery address on record (pickup orders only).</dd>
              )}
            </div>
          </dl>
        </section>
      </div>

      <section className="mt-4 rounded-lg border border-[var(--color-border)] bg-white p-5">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">
          Order history
        </h2>
        {customer.orders.length === 0 ? (
          <p className="mt-3 text-sm text-[var(--color-text-muted)]">No orders yet.</p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead>
                <tr className="border-b border-[var(--color-border)] text-left text-xs uppercase tracking-wide text-[var(--color-text-muted)]">
                  <th className="py-2 pr-4">Order</th>
                  <th className="py-2 pr-4">Status</th>
                  <th className="py-2 pr-4 text-right">Total</th>
                  <th className="py-2 text-right">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--color-border)]">
                {customer.orders.map((o) => (
                  <tr key={o.id} className="hover:bg-[var(--color-muted)]/5">
                    <td className="py-2.5 pr-4">
                      <Link
                        href={`/sales/orders/${o.id}`}
                        className="font-medium text-[var(--color-text)] hover:text-[var(--color-primary)] hover:underline"
                      >
                        #{o.orderNumber}
                      </Link>
                    </td>
                    <td className="py-2.5 pr-4">
                      <span
                        className="inline-block rounded-full px-2 py-0.5 text-xs font-semibold"
                        style={{
                          background: o.status === 'payment_pending' ? '#fef3c7' : o.status === 'delivered' ? '#d1fae5' : '#e0e7ff',
                          color: o.status === 'payment_pending' ? '#92400e' : o.status === 'delivered' ? '#065f46' : '#3730a3',
                        }}
                      >
                        {STATUS_LABELS[o.status] ?? o.status}
                      </span>
                    </td>
                    <td className="whitespace-nowrap py-2.5 pr-4 text-right font-medium text-[var(--color-text)]">
                      {formatPrice(o.total)}
                      {!o.paid && <span className="ml-1 text-xs text-[var(--color-text-muted)]">(unpaid)</span>}
                    </td>
                    <td className="whitespace-nowrap py-2.5 text-right text-[var(--color-text-muted)]">
                      {o.createdAt.toLocaleDateString('en-NG')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
