import { requireDashboardAccess } from '@/lib/dashboard';
import { canUseFeature } from '@/lib/features';
import { listPromotions, listPromotionTargets } from '@/lib/promotions';
import PromotionsView from '../../_components/marketing/PromotionsView';

export const dynamic = 'force-dynamic';

export default async function PromotionsPage() {
  const access = await requireDashboardAccess();

  if (!access.permissions.includes('marketing.manage')) {
    return (
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-[var(--color-text)]">Promotions</h1>
        <p className="mt-2 max-w-xl text-sm text-[var(--color-text-muted)]">
          You don&apos;t have permission to manage promotions.
        </p>
      </div>
    );
  }

  const enabled = await canUseFeature(access.businessId, 'promotions');
  if (!enabled) {
    return (
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-[var(--color-text)]">Promotions</h1>
        <p className="mt-2 max-w-xl text-sm text-[var(--color-text-muted)]">
          Promotions aren&apos;t available on your current plan.
        </p>
      </div>
    );
  }

  const [promotions, targets] = await Promise.all([
    listPromotions(access.businessId),
    listPromotionTargets(access.businessId),
  ]);

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-bold tracking-tight text-[var(--color-text)]">Promotions</h1>
        <p className="mt-1 max-w-2xl text-sm text-[var(--color-text-muted)]">
          Scheduled campaign banners shown on your storefront home page. Max 10 active at a time.
        </p>
      </div>
      <PromotionsView
        promotions={promotions}
        products={targets.products}
        categories={targets.categories}
        discounts={targets.discounts}
      />
    </div>
  );
}
