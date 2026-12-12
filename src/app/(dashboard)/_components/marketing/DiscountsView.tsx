'use client';

// SHOPORA discounts manager — list + create / edit / toggle / delete via API.
// Only the automatic store discounts (StoreDiscount) live here. Coupons and
// promotions are separate sections.

import { useState, useEffect, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import type { DiscountRow } from '@/lib/discounts';

type Option = { id: string; name: string };
type Scope = 'all' | 'products' | 'categories';

const STATUS_STYLES: Record<string, string> = {
  active: 'bg-green-100 text-green-700',
  scheduled: 'bg-amber-100 text-amber-700',
  expired: 'bg-gray-100 text-gray-600',
  disabled: 'bg-gray-100 text-gray-500',
};

function startsShort(d: Date): string {
  return new Date(d).toLocaleDateString('en-NG', { day: '2-digit', month: 'short', year: 'numeric' });
}

function scopeLabel(d: DiscountRow): string {
  if (d.scope === 'all') return 'All products';
  if (d.scope === 'products') {
    return `${d.productIds.length} product${d.productIds.length === 1 ? '' : 's'}`;
  }
  return `${d.categoryIds.length} categor${d.categoryIds.length === 1 ? 'y' : 'ies'}`;
}

function windowLabel(d: DiscountRow): string {
  if (!d.endsAt) return `From ${startsShort(d.startsAt)}`;
  return `${startsShort(d.startsAt)} → ${startsShort(d.endsAt)}`;
}

export default function DiscountsView({
  discounts: initial,
  products,
  categories,
  canEdit,
}: {
  discounts: DiscountRow[];
  products: Option[];
  categories: Option[];
  canEdit: boolean;
}) {
  const router = useRouter();
  const [discounts, setDiscounts] = useState(initial);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [name, setName] = useState('');
  const [type, setType] = useState<'percent' | 'fixed'>('percent');
  const [value, setValue] = useState('');
  const [scope, setScope] = useState<Scope>('all');
  const [startsAt, setStartsAt] = useState('');
  const [endsAt, setEndsAt] = useState('');
  const [enabled, setEnabled] = useState(true);
  const [productIds, setProductIds] = useState<string[]>([]);
  const [categoryIds, setCategoryIds] = useState<string[]>([]);

  useEffect(() => setDiscounts(initial), [initial]);

  function toLocalInputValue(d: Date): string {
    const local = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
    return local.toISOString().slice(0, 16);
  }

  function resetForm() {
    setName('');
    setType('percent');
    setValue('');
    setScope('all');
    setStartsAt(toLocalInputValue(new Date()));
    setEndsAt('');
    setEnabled(true);
    setProductIds([]);
    setCategoryIds([]);
    setError(null);
  }

  function startCreate() {
    setEditingId(null);
    resetForm();
    setShowForm(true);
  }

  function startEdit(d: DiscountRow) {
    setEditingId(d.id);
    setName(d.name);
    setType(d.type);
    setValue(String(d.value));
    setScope(d.scope);
    setStartsAt(toLocalInputValue(new Date(d.startsAt)));
    setEndsAt(d.endsAt ? toLocalInputValue(new Date(d.endsAt)) : '');
    setEnabled(d.enabled);
    setProductIds(d.productIds);
    setCategoryIds(d.categoryIds);
    setError(null);
    setShowForm(true);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const payload = {
        name: name.trim(),
        type,
        value: Number(value),
        scope,
        startsAt: startsAt ? new Date(startsAt).toISOString() : undefined,
        endsAt: endsAt ? new Date(endsAt).toISOString() : null,
        enabled,
        productIds: scope === 'products' ? productIds : [],
        categoryIds: scope === 'categories' ? categoryIds : [],
      };
      const url = editingId ? `/api/discounts/${editingId}` : '/api/discounts';
      const res = await fetch(url, {
        method: editingId ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        const firstField = Array.isArray(data?.errors) && data.errors[0]?.message;
        setError(firstField || data?.error || 'Failed to save');
        return;
      }
      setShowForm(false);
      router.refresh();
    } catch {
      setError('Network error');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(d: DiscountRow) {
    if (!confirm(`Delete "${d.name}"? This is permanent.`)) return;
    const res = await fetch(`/api/discounts/${d.id}`, { method: 'DELETE' });
    if (res.ok) router.refresh();
  }

  return (
    <div className="rounded-lg border border-[var(--color-border)] bg-white">
      <div className="flex items-center justify-between border-b border-[var(--color-border)] px-4 py-3">
        <h2 className="text-sm font-semibold text-[var(--color-text)]">All discounts</h2>
        {canEdit && (
          <button
            onClick={startCreate}
            className="rounded-md bg-[var(--color-primary)] px-3 py-1.5 text-xs font-medium text-white hover:opacity-90"
          >
            + New discount
          </button>
        )}
      </div>

      {showForm && canEdit && (
        <form onSubmit={handleSubmit} className="border-b border-[var(--color-border)] p-4">
          {error && (
            <div className="mb-3 rounded-md border border-red-200 bg-red-50 p-2 text-xs text-red-700">
              {error}
            </div>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label htmlFor="disc-name" className="block text-xs font-medium text-[var(--color-text)]">
                Name *
              </label>
              <input
                id="disc-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                placeholder="e.g. Black Friday 20% off"
                className="mt-1 block w-full rounded-md border border-[var(--color-border)] bg-white px-3 py-1.5 text-sm focus:border-[var(--color-primary)] focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="disc-type" className="block text-xs font-medium text-[var(--color-text)]">
                Type
              </label>
              <select
                id="disc-type"
                value={type}
                onChange={(e) => setType(e.target.value as 'percent' | 'fixed')}
                className="mt-1 block w-full rounded-md border border-[var(--color-border)] bg-white px-3 py-1.5 text-sm focus:border-[var(--color-primary)] focus:outline-none"
              >
                <option value="percent">Percentage off</option>
                <option value="fixed">Fixed amount off</option>
              </select>
            </div>
            <div>
              <label htmlFor="disc-value" className="block text-xs font-medium text-[var(--color-text)]">
                {type === 'percent' ? 'Percentage (1–100) *' : 'Amount off (₦) *'}
              </label>
              <input
                id="disc-value"
                type="number"
                min="0"
                step="0.01"
                value={value}
                onChange={(e) => setValue(e.target.value)}
                required
                className="mt-1 block w-full rounded-md border border-[var(--color-border)] bg-white px-3 py-1.5 text-sm focus:border-[var(--color-primary)] focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="disc-scope" className="block text-xs font-medium text-[var(--color-text)]">
                Applies to
              </label>
              <select
                id="disc-scope"
                value={scope}
                onChange={(e) => setScope(e.target.value as Scope)}
                className="mt-1 block w-full rounded-md border border-[var(--color-border)] bg-white px-3 py-1.5 text-sm focus:border-[var(--color-primary)] focus:outline-none"
              >
                <option value="all">All products</option>
                <option value="products">Selected products</option>
                <option value="categories">Selected categories</option>
              </select>
            </div>
            <div>
              <label htmlFor="disc-enabled" className="block text-xs font-medium text-[var(--color-text)]">
                Status
              </label>
              <select
                id="disc-enabled"
                value={enabled ? 'on' : 'off'}
                onChange={(e) => setEnabled(e.target.value === 'on')}
                className="mt-1 block w-full rounded-md border border-[var(--color-border)] bg-white px-3 py-1.5 text-sm focus:border-[var(--color-primary)] focus:outline-none"
              >
                <option value="on">Enabled</option>
                <option value="off">Disabled</option>
              </select>
            </div>
            <div>
              <label htmlFor="disc-start" className="block text-xs font-medium text-[var(--color-text)]">
                Starts
              </label>
              <input
                id="disc-start"
                type="datetime-local"
                value={startsAt}
                onChange={(e) => setStartsAt(e.target.value)}
                className="mt-1 block w-full rounded-md border border-[var(--color-border)] bg-white px-3 py-1.5 text-sm focus:border-[var(--color-primary)] focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="disc-end" className="block text-xs font-medium text-[var(--color-text)]">
                Ends (optional)
              </label>
              <input
                id="disc-end"
                type="datetime-local"
                value={endsAt}
                onChange={(e) => setEndsAt(e.target.value)}
                className="mt-1 block w-full rounded-md border border-[var(--color-border)] bg-white px-3 py-1.5 text-sm focus:border-[var(--color-primary)] focus:outline-none"
              />
            </div>

            {scope === 'products' && (
              <div className="sm:col-span-2">
                <p className="text-xs font-medium text-[var(--color-text)]">
                  Products ({productIds.length} selected)
                </p>
                <div className="mt-1 max-h-40 overflow-y-auto rounded-md border border-[var(--color-border)] p-2">
                  {products.length === 0 && (
                    <p className="py-2 text-center text-xs text-[var(--color-text-muted)]">No products yet.</p>
                  )}
                  {products.map((p) => (
                    <label key={p.id} className="flex items-center gap-2 px-1 py-1 text-sm text-[var(--color-text)]">
                      <input
                        type="checkbox"
                        checked={productIds.includes(p.id)}
                        onChange={(e) =>
                          setProductIds((prev) =>
                            e.target.checked ? [...prev, p.id] : prev.filter((id) => id !== p.id),
                          )
                        }
                      />
                      {p.name}
                    </label>
                  ))}
                </div>
              </div>
            )}

            {scope === 'categories' && (
              <div className="sm:col-span-2">
                <p className="text-xs font-medium text-[var(--color-text)]">
                  Categories ({categoryIds.length} selected)
                </p>
                <div className="mt-1 max-h-40 overflow-y-auto rounded-md border border-[var(--color-border)] p-2">
                  {categories.length === 0 && (
                    <p className="py-2 text-center text-xs text-[var(--color-text-muted)]">No categories yet.</p>
                  )}
                  {categories.map((c) => (
                    <label key={c.id} className="flex items-center gap-2 px-1 py-1 text-sm text-[var(--color-text)]">
                      <input
                        type="checkbox"
                        checked={categoryIds.includes(c.id)}
                        onChange={(e) =>
                          setCategoryIds((prev) =>
                            e.target.checked ? [...prev, c.id] : prev.filter((id) => id !== c.id),
                          )
                        }
                      />
                      {c.name}
                    </label>
                  ))}
                </div>
              </div>
            )}
          </div>
          <div className="mt-3 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="rounded-md border border-[var(--color-border)] px-3 py-1.5 text-sm hover:bg-gray-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-md bg-[var(--color-primary)] px-3 py-1.5 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50"
            >
              {saving ? 'Saving…' : editingId ? 'Update' : 'Create'}
            </button>
          </div>
        </form>
      )}

      {discounts.length === 0 ? (
        <p className="px-4 py-10 text-center text-sm text-[var(--color-text-muted)]">
          No discounts yet. Create one to run a sale on all or selected products.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead>
              <tr className="border-b border-[var(--color-border)] text-left text-xs uppercase tracking-wide text-[var(--color-text-muted)]">
                <th className="px-4 py-3">Name</th>
                <th className="px-4 py-3">Discount</th>
                <th className="px-4 py-3">Applies to</th>
                <th className="px-4 py-3">Window</th>
                <th className="px-4 py-3">Status</th>
                {canEdit && <th className="px-4 py-3 text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--color-border)]">
              {discounts.map((d) => (
                <tr key={d.id} className="hover:bg-[var(--color-muted)]/5">
                  <td className="px-4 py-3 font-medium text-[var(--color-text)]">{d.name}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-[var(--color-text)]">
                    {d.type === 'percent' ? `${d.value}% off` : `₦${d.value.toLocaleString()} off`}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-[var(--color-text-muted)]">{scopeLabel(d)}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-xs text-[var(--color-text-muted)]">
                    {windowLabel(d)}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3">
                    <span
                      className={`rounded-full px-2 py-0.5 text-xs font-medium capitalize ${STATUS_STYLES[d.status]}`}
                    >
                      {d.status}
                    </span>
                  </td>
                  {canEdit && (
                    <td className="whitespace-nowrap px-4 py-3 text-right">
                      <button
                        onClick={() => startEdit(d)}
                        className="text-xs text-[var(--color-primary)] hover:underline"
                      >
                        Edit
                      </button>
                      <button
                        onClick={() => handleDelete(d)}
                        className="ml-3 text-xs text-red-500 hover:underline"
                      >
                        Delete
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
