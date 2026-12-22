'use client';

import { useEffect, useState } from 'react';
import { formatPrice } from '@/lib/format';

const STATES = [
  { code: 'ABIA', name: 'Abia' },{ code: 'ADAMAWA', name: 'Adamawa' },{ code: 'AKWA_IBOM', name: 'Akwa Ibom' },
  { code: 'ANAMBRA', name: 'Anambra' },{ code: 'BAUCHI', name: 'Bauchi' },{ code: 'BAYELSA', name: 'Bayelsa' },
  { code: 'BENUE', name: 'Benue' },{ code: 'BORNO', name: 'Borno' },{ code: 'CROSS_RIVER', name: 'Cross River' },
  { code: 'DELTA', name: 'Delta' },{ code: 'EBONYI', name: 'Ebonyi' },{ code: 'EDO', name: 'Edo' },
  { code: 'EKITI', name: 'Ekiti' },{ code: 'ENUGU', name: 'Enugu' },{ code: 'GOMBE', name: 'Gombe' },
  { code: 'IMO', name: 'Imo' },{ code: 'JIGAWA', name: 'Jigawa' },{ code: 'KADUNA', name: 'Kaduna' },
  { code: 'KANO', name: 'Kano' },{ code: 'KATSINA', name: 'Katsina' },{ code: 'KEBBI', name: 'Kebbi' },
  { code: 'KOGI', name: 'Kogi' },{ code: 'KWARA', name: 'Kwara' },{ code: 'LAGOS', name: 'Lagos' },
  { code: 'NASARAWA', name: 'Nasarawa' },{ code: 'NIGER', name: 'Niger' },{ code: 'OGUN', name: 'Ogun' },
  { code: 'ONDO', name: 'Ondo' },{ code: 'OSUN', name: 'Osun' },{ code: 'OYO', name: 'Oyo' },
  { code: 'PLATEAU', name: 'Plateau' },{ code: 'RIVERS', name: 'Rivers' },{ code: 'SOKOTO', name: 'Sokoto' },
  { code: 'TARABA', name: 'Taraba' },{ code: 'YOBE', name: 'Yobe' },{ code: 'ZAMFARA', name: 'Zamfara' },
  { code: 'FCT', name: 'Federal Capital Territory' },
];

type Quote = { deliverable: boolean; fee: number; reason?: string; minDays?: number | null; maxDays?: number | null; methodName?: string };

export default function DeliveryEstimate({ slug }: { slug: string }) {
  const [stateCode, setStateCode] = useState('');
  const [quotes, setQuotes] = useState<Quote[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!stateCode) { setQuotes([]); return; }
    let cancelled = false;
    setLoading(true);
    Promise.all([
      fetch(`/api/store/${slug}/delivery-quote?method=standard&state=${encodeURIComponent(stateCode)}`, { cache: 'no-store' }).then((r) => r.json()).catch(() => null),
      fetch(`/api/store/${slug}/delivery-quote?method=express&state=${encodeURIComponent(stateCode)}`, { cache: 'no-store' }).then((r) => r.json()).catch(() => null),
    ]).then((rows) => {
      if (cancelled) return;
      setQuotes(rows.map((r) => r?.quote).filter(Boolean));
    }).finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [slug, stateCode]);

  return (
    <div className="mt-6 rounded-lg border p-4" style={{ borderColor: 'var(--sf-border)', background: 'var(--sf-bg)' }}>
      <p className="text-sm font-bold" style={{ color: 'var(--sf-text)' }}>Delivery estimate</p>
      <p className="mt-1 text-xs text-[var(--sf-muted)]">Choose a state to see delivery fees for this store.</p>
      <select value={stateCode} onChange={(e) => setStateCode(e.target.value)} className="mt-3 w-full rounded-md border px-3 py-2 text-sm" style={{ borderColor: 'var(--sf-border)', background: 'var(--sf-bg)', color: 'var(--sf-text)' }}>
        <option value="">Select a state</option>
        {STATES.map((s) => <option key={s.code} value={s.code}>{s.name}</option>)}
      </select>
      <div className="mt-3 space-y-2 text-sm">
        {loading && <p className="text-[var(--sf-muted)]">Checking delivery fees...</p>}
        {!loading && stateCode && quotes.length === 0 && <p className="text-[var(--sf-muted)]">No delivery quote available.</p>}
        {!loading && quotes.map((q) => (
          <div key={q.methodName} className="flex items-center justify-between gap-3">
            <span style={{ color: 'var(--sf-text)' }}>{q.methodName}</span>
            <span style={{ color: q.deliverable ? 'var(--sf-text)' : '#b91c1c' }}>
              {q.deliverable ? `${formatPrice(q.fee)}${q.minDays != null || q.maxDays != null ? ` (${q.minDays ?? '?'}-${q.maxDays ?? '?'} days)` : ''}` : (q.reason || 'Not deliverable')}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
