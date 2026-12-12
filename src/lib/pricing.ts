// SHOPORA pricing engine — the SINGLE source of truth for how a unit price is
// computed. This module is PURE (no Prisma, no server-only imports) so it is
// shared by server code (cart, checkout, order creation) and client components
// (storefront cards / buy panel) with identical results.
//
// PRECEDENCE RULE (no stacking):
//   For each line the LOWEST resulting unit price wins among:
//     1. the base price        (ProductVariant.priceOverride ?? Product.price)
//     2. Product.discountPrice (when set)
//     3. any applicable ACTIVE store discount rule
//   The result is never below zero. Discounts never add together; only the
//   single cheapest candidate is used.
//
// The server ALWAYS recomputes with this engine. Client-supplied prices or
// discounts are never trusted.

export type DiscountType = 'percent' | 'fixed';
export type DiscountScope = 'all' | 'products' | 'categories';

/** A discount rule as consumed by the engine (decoupled from the DB row). */
export type PricingRule = {
  id: string;
  type: DiscountType;
  value: number;
  scope: DiscountScope;
  productIds: string[];
  categoryIds: string[];
};

/** Round to 2 decimal places (naira/kobo-safe). */
export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

/** Does a rule target the given product/category? */
export function ruleApplies(
  rule: PricingRule,
  productId: string,
  categoryId: string | null | undefined,
): boolean {
  switch (rule.scope) {
    case 'all':
      return true;
    case 'products':
      return rule.productIds.includes(productId);
    case 'categories':
      return categoryId != null && rule.categoryIds.includes(categoryId);
    default:
      return false;
  }
}

/** Candidate unit price after applying one rule to a base price (never < 0). */
export function applyRuleToBase(base: number, rule: PricingRule): number {
  const raw = rule.type === 'percent' ? base * (1 - rule.value / 100) : base - rule.value;
  return Math.max(0, round2(raw));
}

export type UnitPriceSource = 'base' | 'product' | 'discount';

export type UnitPrice = {
  /** Base price before any discount (variant override ?? product price). */
  original: number;
  /** Winning (lowest) effective unit price. */
  unit: number;
  /** original - unit (>= 0). */
  discountAmount: number;
  /** Which candidate produced the winning price. */
  source: UnitPriceSource;
  /** The winning store discount's id when source === 'discount', else null. */
  ruleId: string | null;
};

/**
 * Resolve the effective unit price for one line. Ties are broken in the order
 * base → product discount → store rules (strict `<` improvements only), so the
 * result is deterministic.
 */
export function resolveUnitPrice(input: {
  base: number;
  discountPrice: number | null | undefined;
  productId: string;
  categoryId: string | null | undefined;
  rules: readonly PricingRule[];
}): UnitPrice {
  const { base, discountPrice, productId, categoryId, rules } = input;

  let best = round2(base);
  let source: UnitPriceSource = 'base';
  let ruleId: string | null = null;

  if (discountPrice != null) {
    const dp = round2(discountPrice);
    if (dp < best) {
      best = dp;
      source = 'product';
    }
  }

  for (const rule of rules) {
    if (!ruleApplies(rule, productId, categoryId)) continue;
    const candidate = applyRuleToBase(base, rule);
    if (candidate < best) {
      best = candidate;
      source = 'discount';
      ruleId = rule.id;
    }
  }

  return {
    original: round2(base),
    unit: best,
    discountAmount: round2(Math.max(0, base - best)),
    source,
    ruleId,
  };
}

/** Convenience for display: effective vs original + whole-number percent off. */
export function effectiveDisplayPrice(input: {
  base: number;
  discountPrice: number | null | undefined;
  productId: string;
  categoryId: string | null | undefined;
  rules: readonly PricingRule[];
}): { original: number; effective: number; percent: number | null } {
  const { unit, original } = resolveUnitPrice(input);
  const percent =
    unit < original && original > 0
      ? Math.round((1 - unit / original) * 100)
      : null;
  return { original, effective: unit, percent };
}

// ------------------------------------------------------------------
// Cart-line pricing
// ------------------------------------------------------------------

export type PricingLineInput = {
  productId: string;
  categoryId: string | null;
  /** Base unit price: ProductVariant.priceOverride ?? Product.price. */
  base: number;
  discountPrice: number | null;
  quantity: number;
};

export type PricedLine = {
  productId: string;
  categoryId: string | null;
  original: number;
  unit: number;
  quantity: number;
  lineTotal: number;
  /** Total savings for this line: (original - unit) * quantity. */
  discountAmount: number;
  ruleId: string | null;
};

export type PricedCart = {
  lines: PricedLine[];
  /** Sum of effective line totals (already discounted). */
  subtotal: number;
  /** Sum of all line savings (product + store discounts). */
  discountTotal: number;
  itemCount: number;
};

/**
 * Price a set of cart lines against the given active rules. The single
 * authoritative computation shared by cart display, checkout and order creation.
 */
export function priceLines(
  lines: readonly PricingLineInput[],
  rules: readonly PricingRule[] = [],
): PricedCart {
  const priced: PricedLine[] = lines.map((line) => {
    const { original, unit, discountAmount, ruleId } = resolveUnitPrice({
      base: line.base,
      discountPrice: line.discountPrice,
      productId: line.productId,
      categoryId: line.categoryId,
      rules,
    });
    return {
      productId: line.productId,
      categoryId: line.categoryId,
      original,
      unit,
      quantity: line.quantity,
      lineTotal: round2(unit * line.quantity),
      discountAmount: round2(discountAmount * line.quantity),
      ruleId,
    };
  });

  const subtotal = round2(priced.reduce((s, l) => s + l.lineTotal, 0));
  const discountTotal = round2(priced.reduce((s, l) => s + l.discountAmount, 0));
  const itemCount = priced.reduce((s, l) => s + l.quantity, 0);

  return { lines: priced, subtotal, discountTotal, itemCount };
}
