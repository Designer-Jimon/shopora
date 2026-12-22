// SHOPORA feature gating — SINGLE source of truth for plan-based entitlements.
//
// Pricing tiers are NOT final yet. Every discount/coupon/promotion API route AND
// the checkout pricing path must ask THIS module — never scatter plan-name
// checks around the codebase. When tiers are finalised, change ONLY the body of
// canUseFeature below (e.g. consult getSubscriptionState + plan feature flags);
// no call site needs to change.

export type FeatureKey = 'discounts_coupons' | 'promotions';

/**
 * Whether a business may use a plan-gated feature.
 *
 * TODO(plan-gating): tiers are undecided — this currently returns `true` for
 * every business and plan. It is the ONE switch to flip when pricing tiers ship.
 * Callers already branch on the result, so flipping it here is sufficient.
 */
export async function canUseFeature(
  businessId: string,
  feature: FeatureKey,
): Promise<boolean> {
  // Referenced so the signature is real and the switch is obvious once tiers
  // are final: replace the line below with a plan lookup keyed on businessId.
  void businessId;
  void feature;
  return true;
}
