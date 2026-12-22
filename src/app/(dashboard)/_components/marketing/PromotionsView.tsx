'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import type { PromotionRow } from '@/lib/promotions';

type Option = { id: string; name: string };
type LinkType = 'none' | 'product' | 'category' | 'discount' | 'external_url';
type Placement = 'home_strip' | 'home_mid';

const STATUS_STYLES: Record<string, string> = {
  active: 'bg-green-100 text-green-700',
  scheduled: 'bg-amber-100 text-amber-700',
  expired: 'bg-gray-100 text-gray-600',
  disabled: 'bg-gray-100 text-gray-500',
};

function fmt(d: Date): string {
  return new Date(d).toLocaleDateString('en-NG', { day: '2-digit', month: 'short', year: 'numeric' });
}
function toLocalInputValue(d: Date): string {
  const local = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 16);
}

export default function PromotionsView({
  promotions: initial,
  products,
  categories,
  discounts,
}: {
  promotions: PromotionRow[];
  products: Option[];
  categories: Option[];
  discounts: Option[];
}) {
  const router = useRouter();
  const [promotions, setPromotions] = useState(initial);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);

  const [name, setName] = useState('');
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [ctaLabel, setCtaLabel] = useState('');
  const [linkType, setLinkType] = useState<LinkType>('none');
  const [linkProductId, setLinkProductId] = useState('');
  const [linkCategoryId, setLinkCategoryId] = useState('');
  const [linkDiscountId, setLinkDiscountId] = useState('');
  const [externalUrl, setExternalUrl] = useState('');
  const [placement, setPlacement] = useState<Placement>('home_strip');
  const [sortOrder, setSortOrder] = useState('0');
  const [startsAt, setStartsAt] = useState('');
  const [endsAt, setEndsAt] = useState('');
  const [enabled, setEnabled] = useState(true);

  useEffect(() => setPromotions(initial), [initial]);

  function resetForm() {
    setName('');
    setTitle('');
    setSubtitle('');
    setImageUrl('');
    setCtaLabel('');
    setLinkType('none');
    setLinkProductId('');
    setLinkCategoryId('');
    setLinkDiscountId('');
    setExternalUrl('');
    setPlacement('home_strip');
    setSortOrder('0');
    setStartsAt(toLocalInputValue(new Date()));
    setEndsAt('');
    setEnabled(true);
    setError(null);
  }

  function startCreate() {
    setEditingId(null);
    resetForm();
    setShowForm(true);
  }

  function startEdit(p: PromotionRow) {
    setEditingId(p.id);
    setName(p.name);
    setTitle(p.title);
    setSubtitle(p.subtitle ?? '');
    setImageUrl(p.imageUrl ?? '');
    setCtaLabel(p.ctaLabel ?? '');
    setLinkType(p.linkType);
    setLinkProductId(p.linkProductId ?? '');
    setLinkCategoryId(p.linkCategoryId ?? '');
    setLinkDiscountId(p.linkDiscountId ?? '');
    setExternalUrl(p.externalUrl ?? '');
    setPlacement(p.placement);
    setSortOrder(String(p.sortOrder));
    setStartsAt(toLocalInputValue(new Date(p.startsAt)));
    setEndsAt(p.endsAt ? toLocalInputValue(new Date(p.endsAt)) : '');
    setEnabled(p.enabled);
    setError(null);
    setShowForm(true);
  }

  async function handleUpload(file: File) {
    setUploading(true);
    setError(null);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('kind', 'banner');
      const res = await fetch('/api/businesses/upload', { method: 'POST', body: fd });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.error || 'Upload failed');
        return;
      }
      setImageUrl(data.url);
    } catch {
      setError('Upload failed');
    } finally {
      setUploading(false);
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const payload = {
        name: name.trim(),
        title: title.trim(),
        subtitle: subtitle.trim() || null,
        imageUrl: imageUrl.trim() || null,
        ctaLabel: ctaLabel.trim() || null,
        linkType,
        linkProductId: linkType === 'product' ? linkProductId : null,
        linkCategoryId: linkType === 'category' ? linkCategoryId : null,
        linkDiscountId: linkType === 'discount' ? linkDiscountId : null,
        externalUrl: linkType === 'external_url' ? externalUrl.trim() : null,
        placement,
        sortOrder: Number(sortOrder),
        startsAt: startsAt ? new Date(startsAt).toISOString() : undefined,
        endsAt: endsAt ? new Date(endsAt).toISOString() : null,
        enabled,
      };
      const url = editingId ? `/api/promotions/${editingId}` : '/api/promotions';
      const res = await fetch(url, {
        method: editingId ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        const first = Array.isArray(data?.errors) && data.errors[0]?.message;
        setError(first || data?.error || 'Failed to save');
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

  async function handleDelete(p: PromotionRow) {
    if (!confirm(`Delete "${p.name}"? This is permanent.`)) return;
    const res = await fetch(`/api/promotions/${p.id}`, { method: 'DELETE' });
    if (res.ok) {
      router.refresh();
    } else {
      const data = await res.json().catch(() => null);
      setError(data?.error || 'Failed to delete');
    }
  }

  async function toggleEnabled(p: PromotionRow) {
    setError(null);
    const res = await fetch(`/api/promotions/${p.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled: !p.enabled }),
    });
    if (res.ok) {
      router.refresh();
    } else {
      const data = await res.json().catch(() => null);
      const first = Array.isArray(data?.errors) && data.errors[0]?.message;
      setError(first || data?.error || 'Failed to update');
    }
  }

  return (
    <div className="rounded-lg border border-[var(--color-border)] bg-white">
      <div className="flex items-center justify-between border-b border-[var(--color-border)] px-4 py-3">
        <h2 className="text-sm font-semibold text-[var(--color-text)]">All promotions</h2>
        <button
          onClick={startCreate}
          className="rounded-md bg-[var(--color-primary)] px-3 py-1.5 text-xs font-medium text-white hover:opacity-90"
        >
          + New promotion
        </button>
      </div>

      {error && !showForm && (
        <div className="border-b border-[var(--color-border)] px-4 py-3">
          <div className="rounded-md border border-red-200 bg-red-50 p-2 text-xs text-red-700">{error}</div>
        </div>
      )}

      {showForm && (
        <form onSubmit={handleSubmit} className="border-b border-[var(--color-border)] p-4">
          {error && <div className="mb-3 rounded-md border border-red-200 bg-red-50 p-2 text-xs text-red-700">{error}</div>}
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="p-name" className="block text-xs font-medium text-[var(--color-text)]">Name *</label>
              <input id="p-name" value={name} onChange={(e) => setName(e.target.value)} required className="mt-1 block w-full rounded-md border border-[var(--color-border)] px-3 py-1.5 text-sm" />
            </div>
            <div>
              <label htmlFor="p-title" className="block text-xs font-medium text-[var(--color-text)]">Banner title *</label>
              <input id="p-title" value={title} onChange={(e) => setTitle(e.target.value)} required className="mt-1 block w-full rounded-md border border-[var(--color-border)] px-3 py-1.5 text-sm" />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="p-sub" className="block text-xs font-medium text-[var(--color-text)]">Subtitle</label>
              <input id="p-sub" value={subtitle} onChange={(e) => setSubtitle(e.target.value)} className="mt-1 block w-full rounded-md border border-[var(--color-border)] px-3 py-1.5 text-sm" />
            </div>
            <div>
              <label htmlFor="p-placement" className="block text-xs font-medium text-[var(--color-text)]">Placement</label>
              <select id="p-placement" value={placement} onChange={(e) => setPlacement(e.target.value as Placement)} className="mt-1 block w-full rounded-md border border-[var(--color-border)] bg-white px-3 py-1.5 text-sm">
                <option value="home_strip">Home strip</option>
                <option value="home_mid">Home middle</option>
              </select>
            </div>
            <div>
              <label htmlFor="p-sort" className="block text-xs font-medium text-[var(--color-text)]">Sort order</label>
              <input id="p-sort" type="number" value={sortOrder} onChange={(e) => setSortOrder(e.target.value)} className="mt-1 block w-full rounded-md border border-[var(--color-border)] px-3 py-1.5 text-sm" />
            </div>
            <div>
              <label htmlFor="p-linktype" className="block text-xs font-medium text-[var(--color-text)]">Link type</label>
              <select id="p-linktype" value={linkType} onChange={(e) => setLinkType(e.target.value as LinkType)} className="mt-1 block w-full rounded-md border border-[var(--color-border)] bg-white px-3 py-1.5 text-sm">
                <option value="none">No link</option>
                <option value="product">Product</option>
                <option value="category">Category</option>
                <option value="discount">Discount</option>
                <option value="external_url">External URL</option>
              </select>
            </div>
            <div>
              <label htmlFor="p-cta" className="block text-xs font-medium text-[var(--color-text)]">CTA label</label>
              <input id="p-cta" value={ctaLabel} onChange={(e) => setCtaLabel(e.target.value)} placeholder="Shop now" className="mt-1 block w-full rounded-md border border-[var(--color-border)] px-3 py-1.5 text-sm" />
            </div>
            {linkType === 'product' && (
              <div>
                <label htmlFor="p-product" className="block text-xs font-medium text-[var(--color-text)]">Product *</label>
                <select id="p-product" value={linkProductId} onChange={(e) => setLinkProductId(e.target.value)} className="mt-1 block w-full rounded-md border border-[var(--color-border)] bg-white px-3 py-1.5 text-sm">
                  <option value="">Select product</option>
                  {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </div>
            )}
            {linkType === 'category' && (
              <div>
                <label htmlFor="p-category" className="block text-xs font-medium text-[var(--color-text)]">Category *</label>
                <select id="p-category" value={linkCategoryId} onChange={(e) => setLinkCategoryId(e.target.value)} className="mt-1 block w-full rounded-md border border-[var(--color-border)] bg-white px-3 py-1.5 text-sm">
                  <option value="">Select category</option>
                  {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>
            )}
            {linkType === 'discount' && (
              <div>
                <label htmlFor="p-discount" className="block text-xs font-medium text-[var(--color-text)]">Discount *</label>
                <select id="p-discount" value={linkDiscountId} onChange={(e) => setLinkDiscountId(e.target.value)} className="mt-1 block w-full rounded-md border border-[var(--color-border)] bg-white px-3 py-1.5 text-sm">
                  <option value="">Select discount</option>
                  {discounts.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                </select>
              </div>
            )}
            {linkType === 'external_url' && (
              <div>
                <label htmlFor="p-ext" className="block text-xs font-medium text-[var(--color-text)]">External URL (https) *</label>
                <input id="p-ext" value={externalUrl} onChange={(e) => setExternalUrl(e.target.value)} placeholder="https://..." className="mt-1 block w-full rounded-md border border-[var(--color-border)] px-3 py-1.5 text-sm" />
              </div>
            )}
            <div>
              <label htmlFor="p-start" className="block text-xs font-medium text-[var(--color-text)]">Starts</label>
              <input id="p-start" type="datetime-local" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} className="mt-1 block w-full rounded-md border border-[var(--color-border)] px-3 py-1.5 text-sm" />
            </div>
            <div>
              <label htmlFor="p-end" className="block text-xs font-medium text-[var(--color-text)]">Ends (optional)</label>
              <input id="p-end" type="datetime-local" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} className="mt-1 block w-full rounded-md border border-[var(--color-border)] px-3 py-1.5 text-sm" />
            </div>
            <div>
              <label htmlFor="p-enabled" className="block text-xs font-medium text-[var(--color-text)]">Status</label>
              <select id="p-enabled" value={enabled ? 'on' : 'off'} onChange={(e) => setEnabled(e.target.value === 'on')} className="mt-1 block w-full rounded-md border border-[var(--color-border)] bg-white px-3 py-1.5 text-sm">
                <option value="on">Enabled</option>
                <option value="off">Disabled</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-[var(--color-text)]">Image (uploaded store image)</label>
              <div className="mt-1 flex items-center gap-3">
                <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={(e) => { const f = e.target.files?.[0]; if (f) void handleUpload(f); }} className="block text-sm" />
                {uploading && <span className="text-xs text-[var(--color-text-muted)]">Uploading...</span>}
              </div>
              {imageUrl && <p className="mt-1 truncate text-xs text-[var(--color-text-muted)]">{imageUrl}</p>}
            </div>
          </div>
          <div className="mt-3 flex justify-end gap-2">
            <button type="button" onClick={() => setShowForm(false)} className="rounded-md border border-[var(--color-border)] px-3 py-1.5 text-sm hover:bg-gray-50">Cancel</button>
            <button type="submit" disabled={saving || uploading} className="rounded-md bg-[var(--color-primary)] px-3 py-1.5 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50">{saving ? 'Saving...' : editingId ? 'Update' : 'Create'}</button>
          </div>
        </form>
      )}

      {promotions.length === 0 ? (
        <p className="px-4 py-10 text-center text-sm text-[var(--color-text-muted)]">No promotions yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead>
              <tr className="border-b border-[var(--color-border)] text-left text-xs uppercase tracking-wide text-[var(--color-text-muted)]">
                <th className="px-4 py-3">Name</th>
                <th className="px-4 py-3">Placement</th>
                <th className="px-4 py-3">Window</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--color-border)]">
              {promotions.map((p) => (
                <tr key={p.id}>
                  <td className="px-4 py-3">
                    <p className="font-medium text-[var(--color-text)]">{p.name}</p>
                    <p className="text-xs text-[var(--color-text-muted)]">{p.title}</p>
                  </td>
                  <td className="px-4 py-3 text-[var(--color-text-muted)]">{p.placement === 'home_strip' ? 'Home strip' : 'Home middle'}</td>
                  <td className="px-4 py-3 text-[var(--color-text-muted)]">{fmt(p.startsAt)}{p.endsAt ? ` - ${fmt(p.endsAt)}` : ' onward'}</td>
                  <td className="px-4 py-3">
                    <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_STYLES[p.status] ?? 'bg-gray-100 text-gray-600'}`}>{p.status}</span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="flex justify-end gap-2">
                      <button onClick={() => toggleEnabled(p)} className="rounded-md border border-[var(--color-border)] px-2 py-1 text-xs hover:bg-gray-50">{p.enabled ? 'Disable' : 'Enable'}</button>
                      <button onClick={() => startEdit(p)} className="rounded-md border border-[var(--color-border)] px-2 py-1 text-xs hover:bg-gray-50">Edit</button>
                      <button onClick={() => handleDelete(p)} className="rounded-md border border-red-200 px-2 py-1 text-xs text-red-600 hover:bg-red-50">Delete</button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
