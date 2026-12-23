export type SpecRow = { key: string; value: string };
export type SpecGroup = { group: string; items: SpecRow[] };

export type ProductDetailsInput = {
  description?: unknown;
  descriptionRich?: unknown;
  keyFeatures?: unknown;
  specificationsJson?: unknown;
  brand?: unknown;
  model?: unknown;
  warranty?: unknown;
  whatsInBox?: unknown;
  weight?: unknown;
};

export type NormalizedProductDetails = {
  description: string | null;
  descriptionRich: string | null;
  keyFeatures: string[] | null;
  specificationsJson: SpecGroup[] | null;
  brand: string | null;
  model: string | null;
  warranty: string | null;
  whatsInBox: string | null;
  weight: number | null;
};

const MAX_DESC = 5000;
const MAX_RICH = 20000;
const MAX_FEATURES = 10;
const MAX_FEATURE_LEN = 160;
const MAX_GROUPS = 10;
const MAX_ROWS_TOTAL = 30;
const MAX_GROUP_NAME = 60;
const MAX_KEY = 60;
const MAX_VALUE = 240;
const MAX_SHORT = 120;

function asString(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const s = v.replace(/\r\n/g, '\n').trim();
  return s ? s : null;
}

function bounded(v: unknown, max: number): string | null {
  const s = asString(v);
  if (!s) return null;
  if (s.length > max) throw new Error(`Value exceeds ${max} characters`);
  return s;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeRichText(input: unknown): string | null {
  const raw = asString(input);
  if (!raw) return null;
  if (raw.length > MAX_RICH) throw new Error(`Description is too long (max ${MAX_RICH} chars)`);
  // Strip tags/comments and normalize to plain text paragraphs/bullets only.
  const noScripts = raw
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ');
  const withBreaks = noScripts
    .replace(/<li\b[^>]*>/gi, '\n- ')
    .replace(/<\/(p|div|li|h1|h2|h3|h4|h5|h6|ul|ol|br|tr)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n');
  const stripped = withBreaks.replace(/<[^>]+>/g, ' ');
  const decoded = stripped
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");
  const lines = decoded
    .split('\n')
    .map((l) => l.replace(/[ \t]+/g, ' ').trim())
    .filter((l) => l.length > 0);
  if (lines.length === 0) return null;
  const joined = lines.join('\n');
  if (joined.length > MAX_RICH) throw new Error(`Description is too long (max ${MAX_RICH} chars)`);
  return joined;
}

export function richTextToSafeHtml(value: string | null | undefined): string | null {
  if (!value) return null;
  const lines = value.replace(/\r\n/g, '\n').split('\n').map((l) => l.trim()).filter(Boolean);
  if (lines.length === 0) return null;
  const blocks: string[] = [];
  let list: string[] = [];
  const flushList = () => {
    if (list.length === 0) return;
    blocks.push(`<ul>${list.map((i) => `<li>${escapeHtml(i)}</li>`).join('')}</ul>`);
    list = [];
  };
  for (const line of lines) {
    const m = line.match(/^[-*]\s+(.*)$/);
    if (m) {
      const item = m[1].trim();
      if (item) list.push(item);
      continue;
    }
    flushList();
    blocks.push(`<p>${escapeHtml(line)}</p>`);
  }
  flushList();
  return blocks.join('') || null;
}

function normalizeKeyFeatures(input: unknown): string[] | null {
  if (input === undefined || input === null || input === '') return null;
  let items: unknown[] = [];
  if (Array.isArray(input)) items = input;
  else if (typeof input === 'string') {
    items = input.split(/\r?\n|,/);
  } else {
    throw new Error('Key features must be a list of strings');
  }
  const out = items
    .map((v) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : ''))
    .filter(Boolean)
    .map((v) => {
      if (v.length > MAX_FEATURE_LEN) throw new Error(`Each feature must be at most ${MAX_FEATURE_LEN} characters`);
      return v;
    });
  if (out.length === 0) return null;
  if (out.length > MAX_FEATURES) throw new Error(`At most ${MAX_FEATURES} key features are allowed`);
  return out;
}

function asRecord(v: unknown): Record<string, unknown> | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  return v as Record<string, unknown>;
}

function normalizeSpecs(input: unknown): SpecGroup[] | null {
  if (input === undefined || input === null || input === '') return null;
  let value: unknown = input;
  if (typeof input === 'string') {
    const s = input.trim();
    if (!s) return null;
    try { value = JSON.parse(s); } catch { throw new Error('Specifications must be valid JSON'); }
  }
  if (!Array.isArray(value)) throw new Error('Specifications must be an array of groups');
  if (value.length > MAX_GROUPS) throw new Error(`At most ${MAX_GROUPS} specification groups are allowed`);
  let totalRows = 0;
  const groups: SpecGroup[] = [];
  for (const rawGroup of value) {
    const g = asRecord(rawGroup);
    if (!g) throw new Error('Each specification group must be an object');
    const groupName = bounded(g.group ?? g.name, MAX_GROUP_NAME);
    if (!groupName) throw new Error('Specification group name is required');
    const rowsIn = g.items ?? g.rows;
    if (!Array.isArray(rowsIn)) throw new Error('Specification group items must be an array');
    const items: SpecRow[] = [];
    for (const rawRow of rowsIn) {
      const r = asRecord(rawRow);
      if (!r) throw new Error('Specification row must be an object');
      const key = bounded(r.key ?? r.name, MAX_KEY);
      const val = bounded(r.value, MAX_VALUE);
      if (!key || !val) throw new Error('Specification key and value are required');
      items.push({ key, value: val });
      totalRows++;
      if (totalRows > MAX_ROWS_TOTAL) throw new Error(`At most ${MAX_ROWS_TOTAL} specification rows are allowed`);
    }
    if (items.length === 0) continue;
    groups.push({ group: groupName, items });
  }
  return groups.length > 0 ? groups : null;
}

function normalizeWeight(input: unknown): number | null {
  if (input === undefined || input === null || input === '') return null;
  const n = typeof input === 'number' ? input : typeof input === 'string' ? Number(input) : NaN;
  if (!Number.isFinite(n) || n < 0) throw new Error('Weight must be a non-negative number');
  if (n > 999999) throw new Error('Weight is too large');
  return Math.round(n * 100) / 100;
}

export function normalizeProductDetails(input: ProductDetailsInput): NormalizedProductDetails {
  const description = bounded(input.description, MAX_DESC);
  const descriptionRich = sanitizeRichText(input.descriptionRich ?? input.description);
  const keyFeatures = normalizeKeyFeatures(input.keyFeatures);
  const specificationsJson = normalizeSpecs(input.specificationsJson);
  const brand = bounded(input.brand, MAX_SHORT);
  const model = bounded(input.model, MAX_SHORT);
  const warranty = bounded(input.warranty, 240);
  const whatsInBox = bounded(input.whatsInBox, 1000);
  const weight = normalizeWeight(input.weight);
  return {
    description,
    descriptionRich,
    keyFeatures,
    specificationsJson,
    brand,
    model,
    warranty,
    whatsInBox,
    weight,
  };
}

export function parseProductDetailsFromBody(body: Record<string, unknown>) {
  return normalizeProductDetails({
    description: body.description,
    descriptionRich: body.descriptionRich,
    keyFeatures: body.keyFeatures,
    specificationsJson: body.specificationsJson,
    brand: body.brand,
    model: body.model,
    warranty: body.warranty,
    whatsInBox: body.whatsInBox,
    weight: body.weight,
  });
}

export function safeStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((v): v is string => typeof v === 'string').map((v) => v.trim()).filter(Boolean).slice(0, MAX_FEATURES);
}

export function safeSpecGroups(value: unknown): SpecGroup[] {
  if (!Array.isArray(value)) return [];
  const out: SpecGroup[] = [];
  let rows = 0;
  for (const rawGroup of value) {
    const g = asRecord(rawGroup);
    if (!g) continue;
    const group = typeof g.group === 'string' ? g.group.trim() : '';
    const itemsIn = Array.isArray(g.items) ? g.items : [];
    if (!group) continue;
    const items: SpecRow[] = [];
    for (const rawRow of itemsIn) {
      const r = asRecord(rawRow);
      if (!r) continue;
      const key = typeof r.key === 'string' ? r.key.trim() : '';
      const val = typeof r.value === 'string' ? r.value.trim() : '';
      if (!key || !val) continue;
      items.push({ key, value: val });
      rows++;
      if (rows >= MAX_ROWS_TOTAL) break;
    }
    if (items.length) out.push({ group, items });
    if (out.length >= MAX_GROUPS || rows >= MAX_ROWS_TOTAL) break;
  }
  return out;
}
