import { requireDashboardAccess } from '@/lib/dashboard';
import { canUseFeature } from '@/lib/features';
import { listDiscounts, listDiscountTargets } from '@/lib/discounts';
import DiscountsView from '../../_components/marketing/DiscountsView';

export const dynamic = 'force-dynamic';

export default async function DiscountsPage() {
  const access = await requireDashboardAccess();

  if (!access.permissions.includes('marketing.manage')) {
    return (
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-[var(--color-text)]">Discounts</h1>
        <p className="mt-2 max-w-xl text-sm text-[var(--color-text-muted)]">
          You don&apos;t have permission to manage this store&apos;s discounts.
        </p>
      </div>
    );
  }

  const enabled = await canUseFeature(access.businessId, 'discounts_coupons');
  if (!enabled) {
    return (
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-[var(--color-text)]">Discounts</h1>
        <p className="mt-2 max-w-xl text-sm text-[var(--color-text-muted)]">
          Discounts aren&apos;t available on your current plan. Upgrade to run automatic sales.
        </p>
      </div>
    );
  }

  const [discounts, targets] = await Promise.all([
    listDiscounts(access.businessId, { status: 'all' }),
    listDiscountTargets(access.businessId),
  ]);

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-bold tracking-tight text-[var(--color-text)]">Discounts</h1>
        <p className="mt-1 max-w-2xl text-sm text-[var(--color-text-muted)]">
          Automatic discounts applied at checkout. When several apply to a product, the
          customer always gets the lowest price — discounts never stack.
        </p>
      </div>

      <DiscountsView
        discounts={discounts}
        products={targets.products}
        categories={targets.categories}
        canEdit
      />
    </div>
  );
}
