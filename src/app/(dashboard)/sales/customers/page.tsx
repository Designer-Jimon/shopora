import Link from 'next/link';
import { requireDashboardAccess } from '@/lib/dashboard';
import { formatPrice } from '@/lib/format';
import {
  listCustomers,
  CUSTOMER_SORTS,
  type CustomerListRow,
} from '@/lib/customers';

export const dynamic = 'force-dynamic';

function pageHref(params: { q?: string; sort?: string; page?: number }): string {
  const usp = new URLSearchParams();
  if (params.q) usp.set('q', params.q);
  if (params.sort && params.sort !== 'recent') usp.set('sort', params.sort);
  if (params.page && params.page > 1) usp.set('page', String(params.page));
  const qs = usp.toString();
  return qs ? `/sales/customers?${qs}` : '/sales/customers';
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const a = parts[0]?.[0] ?? '?';
  const b = parts.length > 1 ? parts[parts.length - 1][0] : '';
  return (a + b).toUpperCase();
}

function CustomerAvatar({ name }: { name: string }) {
  return (
    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--color-primary-50)] text-xs font-bold text-[var(--color-primary)]">
      {initials(name)}
    </span>
  );
}

export default async function CustomersPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; sort?: string; page?: string }>;
}) {
  const sp = await searchParams;
  const access = await requireDashboardAccess();

  if (!access.permissions.includes('customers.read')) {
    return (
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-[var(--color-text)]">Customers</h1>
        <p className="mt-2 max-w-xl text-sm text-[var(--color-text-muted)]">
          You don&apos;t have permission to view this store&apos;s customers.
        </p>
      </div>
    );
  }

  const q = (sp.q ?? '').trim();
  const sort = sp.sort ?? 'recent';
  const result = await listCustomers({
    businessId: access.businessId,
    search: q,
    sort,
    page: sp.page,
  });

  const totalPages = Math.max(1, Math.ceil(result.total / result.pageSize));
  const hasPrev = result.page > 1;
  const hasNext = result.page < totalPages;

  return (
    <div>
      <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--color-text)]">Customers</h1>
          <p className="mt-1 max-w-xl text-sm text-[var(--color-text-muted)]">
            {result.total === 0
              ? 'Your customers, derived from checkout orders.'
              : `${result.total} customer${result.total === 1 ? '' : 's'} derived from your orders.`}
          </p>
        </div>
      </div>

      {/* Search + sort (plain GET form — no client JS) */}
      <form method="get" action="/sales/customers" className="mt-6 flex flex-col gap-2 sm:flex-row sm:items-center">
        <input
          type="search"
          name="q"
          defaultValue={q}
          placeholder="Search name, email or phone"
          className="w-full rounded-md border border-[var(--color-border)] bg-white px-3 py-2 text-sm text-[var(--color-text)] outline-none focus:border-[var(--color-primary)] sm:max-w-xs"
        />
        <div className="flex items-center gap-2">
          <select
            name="sort"
            defaultValue={result.sort}
            aria-label="Sort customers"
            className="rounded-md border border-[var(--color-border)] bg-white px-3 py-2 text-sm text-[var(--color-text)] outline-none focus:border-[var(--color-primary)]"
          >
            {CUSTOMER_SORTS.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
          <button
            type="submit"
            className="rounded-md bg-[var(--color-primary)] px-4 py-2 text-sm font-semibold text-white hover:opacity-90"
          >
            Search
          </button>
        </div>
      </form>

      {result.rows.length === 0 && (
        <div className="mt-6 rounded-lg border border-dashed border-[var(--color-border)] bg-white p-10 text-center">
          <p className="text-sm font-medium text-[var(--color-text)]">
            {q ? 'No customers match your search' : 'No customers yet'}
          </p>
          <p className="mt-1 text-sm text-[var(--color-text-muted)]">
            {q
              ? 'Try a different name, email or phone number.'
              : 'Once customers place orders at your storefront, they will appear here.'}
          </p>
        </div>
      )}

      {result.rows.length > 0 && (
        <>
          {/* Mobile: stacked cards */}
          <ul className="mt-6 space-y-3 sm:hidden">
            {result.rows.map((c) => (
              <li key={c.ref}>
                <Link
                  href={`/sales/customers/${c.ref}`}
                  className="block rounded-lg border border-[var(--color-border)] bg-white p-4 hover:border-[var(--color-primary)]"
                >
                  <div className="flex items-center gap-3">
                    <CustomerAvatar name={c.name} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-[var(--color-text)]">{c.name}</p>
                      <p className="truncate text-xs text-[var(--color-text-muted)]">{c.email}</p>
                    </div>
                  </div>
                  <dl className="mt-3 grid grid-cols-3 gap-2 text-xs">
                    <div>
                      <dt className="text-[var(--color-text-muted)]">Orders</dt>
                      <dd className="font-semibold text-[var(--color-text)]">{c.orderCount}</dd>
                    </div>
                    <div>
                      <dt className="text-[var(--color-text-muted)]">Spent</dt>
                      <dd className="font-semibold text-[var(--color-text)]">{formatPrice(c.totalSpent)}</dd>
                    </div>
                    <div>
                      <dt className="text-[var(--color-text-muted)]">Last order</dt>
                      <dd className="font-semibold text-[var(--color-text)]">
                        {c.lastOrderAt.toLocaleDateString('en-NG')}
                      </dd>
                    </div>
                  </dl>
                </Link>
              </li>
            ))}
          </ul>

          {/* Desktop: table */}
          <div className="mt-6 hidden overflow-x-auto rounded-lg border border-[var(--color-border)] bg-white sm:block">
            <table className="min-w-full text-sm">
              <thead>
                <tr className="border-b border-[var(--color-border)] text-left text-xs uppercase tracking-wide text-[var(--color-text-muted)]">
                  <th className="px-4 py-3">Customer</th>
                  <th className="px-4 py-3">Phone</th>
                  <th className="px-4 py-3 text-right">Orders</th>
                  <th className="px-4 py-3 text-right">Total spent</th>
                  <th className="px-4 py-3 text-right">Last order</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--color-border)]">
                {result.rows.map((c: CustomerListRow) => (
                  <tr key={c.ref} className="hover:bg-[var(--color-muted)]/5">
                    <td className="px-4 py-3">
                      <Link href={`/sales/customers/${c.ref}`} className="flex items-center gap-3">
                        <CustomerAvatar name={c.name} />
                        <span className="min-w-0">
                          <span className="block truncate font-medium text-[var(--color-text)] hover:text-[var(--color-primary)] hover:underline">
                            {c.name}
                          </span>
                          <span className="block truncate text-xs text-[var(--color-text-muted)]">{c.email}</span>
                        </span>
                      </Link>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-[var(--color-text)]">
                      {c.phone ?? '—'}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right text-[var(--color-text)]">
                      {c.orderCount}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right font-medium text-[var(--color-text)]">
                      {formatPrice(c.totalSpent)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right text-[var(--color-text-muted)]">
                      {c.lastOrderAt.toLocaleDateString('en-NG')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="mt-4 flex items-center justify-between text-sm">
              {hasPrev ? (
                <Link
                  href={pageHref({ q, sort: result.sort, page: result.page - 1 })}
                  className="rounded-md border border-[var(--color-border)] px-3 py-1.5 font-medium text-[var(--color-text)] hover:border-[var(--color-primary)]"
                >
                  ← Previous
                </Link>
              ) : (
                <span className="rounded-md border border-transparent px-3 py-1.5 text-[var(--color-text-muted)]">
                  ← Previous
                </span>
              )}
              <span className="text-[var(--color-text-muted)]">
                Page {result.page} of {totalPages}
              </span>
              {hasNext ? (
                <Link
                  href={pageHref({ q, sort: result.sort, page: result.page + 1 })}
                  className="rounded-md border border-[var(--color-border)] px-3 py-1.5 font-medium text-[var(--color-text)] hover:border-[var(--color-primary)]"
                >
                  Next →
                </Link>
              ) : (
                <span className="rounded-md border border-transparent px-3 py-1.5 text-[var(--color-text-muted)]">
                  Next →
                </span>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
