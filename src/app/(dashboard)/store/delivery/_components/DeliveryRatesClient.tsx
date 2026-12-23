'use client';

import { useEffect, useMemo, useState } from 'react';
import { NIGERIA_DELIVERY_STATES } from '@/lib/delivery/types';

type Rate = { methodId: 'standard' | 'express'; methodName: string; fee: number; minDays: number | null; maxDays: number | null; isActive: boolean };
type Zone = { stateCode: string; name: string; isActive: boolean; rates: Rate[] };
type ApiRate = { methodId?: unknown; fee?: unknown; minDays?: unknown; maxDays?: unknown; isActive?: unknown };
type ApiZone = { stateCode?: unknown; name?: unknown; isActive?: unknown; rates?: ApiRate[] };

const METHODS: { id: 'standard' | 'express'; name: string }[] = [
  { id: 'standard', name: 'Standard Delivery' },
  { id: 'express', name: 'Express Delivery' },
];

function blankZone(stateCode: string, name: string): Zone {
  return {
    stateCode,
    name,
    isActive: true,
    rates: METHODS.map((m) => ({ methodId: m.id, methodName: m.name, fee: 0, minDays: null, maxDays: null, isActive: true })),
  };
}

export default function DeliveryRatesClient({ canWrite }: { canWrite: boolean }) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [mode, setMode] = useState<'flat' | 'per_state'>('flat');
  const [defaultFee, setDefaultFee] = useState<string>('');
  const [zones, setZones] = useState<Zone[]>([]);

  useEffect(() => {
    (async () => {
      setLoading(true);
      try {
        const res = await fetch('/api/settings/delivery-rates', { cache: 'no-store' });
        const data = await res.json();
        if (!res.ok) throw new Error(data?.error || 'Failed to load delivery rates');
        setMode(data.mode === 'per_state' ? 'per_state' : 'flat');
        setDefaultFee(data.defaultFee == null ? '' : String(data.defaultFee));
        const byCode = new Map<string, Zone>();
        for (const z of (data.zones || []) as ApiZone[]) {
          const stateCode = typeof z.stateCode === 'string' ? z.stateCode : '';
          if (!stateCode) continue;
          const name = typeof z.name === 'string' ? z.name : stateCode;
          const rates = METHODS.map((m) => {
            const r = (z.rates || []).find((x) => x.methodId === m.id);
            return {
              methodId: m.id,
              methodName: m.name,
              fee: Number(r?.fee ?? 0),
              minDays: typeof r?.minDays === 'number' ? r.minDays : r?.minDays == null ? null : Number(r.minDays),
              maxDays: typeof r?.maxDays === 'number' ? r.maxDays : r?.maxDays == null ? null : Number(r.maxDays),
              isActive: r?.isActive !== false,
            } as Rate;
          });
          byCode.set(stateCode, { stateCode, name, isActive: z.isActive !== false, rates });
        }
        setZones(NIGERIA_DELIVERY_STATES.map((s) => byCode.get(s.code) ?? { ...blankZone(s.code, s.name), isActive: false }));
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Failed to load delivery rates');
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const enabledCount = useMemo(() => zones.filter((z) => z.isActive).length, [zones]);

  function updateZone(code: string, patch: Partial<Zone>) {
    setZones((prev) => prev.map((z) => (z.stateCode === code ? { ...z, ...patch } : z)));
  }
  function updateRate(code: string, methodId: 'standard' | 'express', patch: Partial<Rate>) {
    setZones((prev) => prev.map((z) => z.stateCode !== code ? z : ({
      ...z,
      rates: z.rates.map((r) => r.methodId === methodId ? { ...r, ...patch } : r),
    })));
  }

  async function save() {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const payload = {
        mode,
        defaultFee: defaultFee === '' ? null : Number(defaultFee),
        zones: zones.filter((z) => z.isActive || z.rates.some((r) => r.fee > 0 || r.minDays != null || r.maxDays != null)).map((z) => ({
          stateCode: z.stateCode,
          isActive: z.isActive,
          rates: z.rates.map((r) => ({ methodId: r.methodId, fee: Number(r.fee || 0), minDays: r.minDays, maxDays: r.maxDays, isActive: r.isActive })),
        })),
      };
      const res = await fetch('/api/settings/delivery-rates', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error || 'Failed to save delivery rates');
      setNotice('Delivery rates saved.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to save delivery rates');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mx-auto max-w-6xl">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--color-text)]">Delivery Rates</h1>
          <p className="mt-1 text-sm text-[var(--color-text-muted)]">
            Set how delivery fees are calculated. Per-state mode uses state rates; unlisted or disabled states are not deliverable unless you set a default fee.
          </p>
        </div>
        {canWrite && (
          <button type="button" onClick={save} disabled={saving || loading} className="rounded-md px-4 py-2 text-sm font-semibold text-white disabled:opacity-60" style={{ background: 'var(--color-primary)' }}>
            {saving ? 'Saving...' : 'Save delivery rates'}
          </button>
        )}
      </div>

      {error && <div className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}
      {notice && <div className="mt-4 rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-700">{notice}</div>}

      <div className="mt-6 grid gap-4 rounded-xl border border-[var(--color-border)] bg-white p-4 sm:grid-cols-3">
        <label className="text-sm">
          <span className="font-medium text-[var(--color-text)]">Delivery mode</span>
          <select value={mode} onChange={(e) => setMode(e.target.value as 'flat' | 'per_state')} disabled={!canWrite || loading} className="mt-1 block w-full rounded-md border border-[var(--color-border)] px-3 py-2">
            <option value="flat">Flat (legacy)</option>
            <option value="per_state">Per state</option>
          </select>
        </label>
        <label className="text-sm">
          <span className="font-medium text-[var(--color-text)]">Default fee (optional)</span>
          <input value={defaultFee} onChange={(e) => setDefaultFee(e.target.value)} disabled={!canWrite || loading} inputMode="numeric" placeholder="Leave empty for no fallback" className="mt-1 block w-full rounded-md border border-[var(--color-border)] px-3 py-2" />
          <span className="mt-1 block text-xs text-[var(--color-text-muted)]">Used only in per-state mode when a state has no active rate.</span>
        </label>
        <div className="text-sm">
          <span className="font-medium text-[var(--color-text)]">Coverage</span>
          <p className="mt-2 text-[var(--color-text-muted)]">{enabledCount} of {zones.length} states enabled. Pickup stays free and optional.</p>
        </div>
      </div>

      <div className="mt-6 overflow-x-auto rounded-xl border border-[var(--color-border)] bg-white">
        <table className="min-w-full text-left text-sm">
          <thead className="bg-[var(--color-tint,#F9FAFB)] text-xs uppercase tracking-wide text-[var(--color-text-muted)]">
            <tr>
              <th className="px-3 py-2">State</th>
              <th className="px-3 py-2">Enabled</th>
              <th className="px-3 py-2">Standard fee</th>
              <th className="px-3 py-2">Standard ETA (days)</th>
              <th className="px-3 py-2">Express fee</th>
              <th className="px-3 py-2">Express ETA (days)</th>
            </tr>
          </thead>
          <tbody>
            {zones.map((z) => {
              const standard = z.rates.find((r) => r.methodId === 'standard')!;
              const express = z.rates.find((r) => r.methodId === 'express')!;
              return (
                <tr key={z.stateCode} className="border-t border-[var(--color-border)] align-top">
                  <td className="px-3 py-2 font-medium text-[var(--color-text)]">{z.name}</td>
                  <td className="px-3 py-2"><input type="checkbox" checked={z.isActive} disabled={!canWrite || loading} onChange={(e) => updateZone(z.stateCode, { isActive: e.target.checked })} /></td>
                  <td className="px-3 py-2"><input value={standard.fee} disabled={!canWrite || loading} onChange={(e) => updateRate(z.stateCode, 'standard', { fee: Number(e.target.value || 0) })} className="w-28 rounded border border-[var(--color-border)] px-2 py-1" inputMode="numeric" /></td>
                  <td className="px-3 py-2">
                    <div className="flex items-center gap-1">
                      <input value={standard.minDays ?? ''} disabled={!canWrite || loading} onChange={(e) => updateRate(z.stateCode, 'standard', { minDays: e.target.value === '' ? null : Number(e.target.value) })} className="w-16 rounded border border-[var(--color-border)] px-2 py-1" placeholder="min" />
                      <span>-</span>
                      <input value={standard.maxDays ?? ''} disabled={!canWrite || loading} onChange={(e) => updateRate(z.stateCode, 'standard', { maxDays: e.target.value === '' ? null : Number(e.target.value) })} className="w-16 rounded border border-[var(--color-border)] px-2 py-1" placeholder="max" />
                    </div>
                  </td>
                  <td className="px-3 py-2"><input value={express.fee} disabled={!canWrite || loading} onChange={(e) => updateRate(z.stateCode, 'express', { fee: Number(e.target.value || 0) })} className="w-28 rounded border border-[var(--color-border)] px-2 py-1" inputMode="numeric" /></td>
                  <td className="px-3 py-2">
                    <div className="flex items-center gap-1">
                      <input value={express.minDays ?? ''} disabled={!canWrite || loading} onChange={(e) => updateRate(z.stateCode, 'express', { minDays: e.target.value === '' ? null : Number(e.target.value) })} className="w-16 rounded border border-[var(--color-border)] px-2 py-1" placeholder="min" />
                      <span>-</span>
                      <input value={express.maxDays ?? ''} disabled={!canWrite || loading} onChange={(e) => updateRate(z.stateCode, 'express', { maxDays: e.target.value === '' ? null : Number(e.target.value) })} className="w-16 rounded border border-[var(--color-border)] px-2 py-1" placeholder="max" />
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
