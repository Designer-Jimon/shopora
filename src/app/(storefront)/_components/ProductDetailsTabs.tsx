'use client';

import { useState } from 'react';
import { richTextToSafeHtml, type SpecGroup } from '@/lib/product-details';

type TabKey = 'details' | 'specifications' | 'feedback';

export default function ProductDetailsTabs({
  descriptionRich,
  description,
  keyFeatures,
  specifications,
  hasFeedback,
}: {
  descriptionRich: string | null;
  description: string | null;
  keyFeatures: string[];
  specifications: SpecGroup[];
  hasFeedback: boolean;
}) {
  const tabs: { key: TabKey; label: string; show: boolean }[] = [
    { key: 'details', label: 'Product Details', show: true },
    { key: 'specifications', label: 'Specifications', show: true },
    { key: 'feedback', label: 'Feedback', show: hasFeedback },
  ];
  const visible = tabs.filter((t) => t.show);
  const [active, setActive] = useState<TabKey>('details');
  const current = visible.some((t) => t.key === active) ? active : 'details';
  const safeHtml = richTextToSafeHtml(descriptionRich ?? description);

  return (
    <section className="mt-8 rounded-xl border bg-[var(--sf-bg)]" style={{ borderColor: 'var(--sf-border)' }}>
      <div className="flex gap-1 overflow-x-auto border-b px-3 pt-3" style={{ borderColor: 'var(--sf-border)' }}>
        {visible.map((tab) => {
          const on = tab.key === current;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActive(tab.key)}
              className="whitespace-nowrap rounded-t-md px-4 py-2 text-sm font-semibold"
              style={{
                color: on ? 'var(--sf-primary)' : 'var(--sf-muted)',
                borderBottom: on ? '2px solid var(--sf-primary)' : '2px solid transparent',
                background: on ? 'var(--sf-tint)' : 'transparent',
              }}
              aria-selected={on}
              role="tab"
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      <div className="p-4 sm:p-6" role="tabpanel">
        {current === 'details' && (
          <div className="space-y-5">
            <div>
              <h2 className="text-base font-bold" style={{ color: 'var(--sf-text)' }}>Description</h2>
              {safeHtml ? (
                <div
                  className="prose-sm mt-3 max-w-none text-sm leading-7 text-[var(--sf-text)] [&_p]:mb-3 [&_ul]:list-disc [&_ul]:pl-5 [&_li]:mb-1"
                  dangerouslySetInnerHTML={{ __html: safeHtml }}
                />
              ) : (
                <p className="mt-3 text-sm text-[var(--sf-muted)]">No description provided for this product yet.</p>
              )}
            </div>

            <div>
              <h3 className="text-base font-bold" style={{ color: 'var(--sf-text)' }}>Key features</h3>
              {keyFeatures.length > 0 ? (
                <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-[var(--sf-text)]">
                  {keyFeatures.map((feature, i) => (
                    <li key={`${i}-${feature}`}>{feature}</li>
                  ))}
                </ul>
              ) : (
                <p className="mt-3 text-sm text-[var(--sf-muted)]">No key features listed.</p>
              )}
            </div>
          </div>
        )}

        {current === 'specifications' && (
          <div>
            <h2 className="text-base font-bold" style={{ color: 'var(--sf-text)' }}>Specifications</h2>
            {specifications.length > 0 ? (
              <div className="mt-4 space-y-5">
                {specifications.map((group, gi) => (
                  <div key={`${group.group}-${gi}`} className="overflow-hidden rounded-lg border" style={{ borderColor: 'var(--sf-border)' }}>
                    <div className="px-4 py-2 text-sm font-semibold" style={{ background: 'var(--sf-tint)', color: 'var(--sf-text)' }}>
                      {group.group}
                    </div>
                    <dl>
                      {group.items.map((row, ri) => (
                        <div key={`${row.key}-${ri}`} className="grid grid-cols-1 gap-1 border-t px-4 py-3 sm:grid-cols-[220px_1fr]" style={{ borderColor: 'var(--sf-border)' }}>
                          <dt className="text-sm font-medium text-[var(--sf-muted)]">{row.key}</dt>
                          <dd className="text-sm text-[var(--sf-text)]">{row.value}</dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                ))}
              </div>
            ) : (
              <p className="mt-3 text-sm text-[var(--sf-muted)]">No specifications provided for this product yet.</p>
            )}
          </div>
        )}

        {current === 'feedback' && hasFeedback && (
          <div>
            <h2 className="text-base font-bold" style={{ color: 'var(--sf-text)' }}>Customer feedback</h2>
            <p className="mt-3 text-sm text-[var(--sf-muted)]">Reviews will appear here.</p>
          </div>
        )}
      </div>
    </section>
  );
}
