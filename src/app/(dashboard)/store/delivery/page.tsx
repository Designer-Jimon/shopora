import { requireDashboardAccess } from '@/lib/dashboard';
import DeliveryRatesClient from './_components/DeliveryRatesClient';

export const dynamic = 'force-dynamic';

export default async function StoreDeliveryPage() {
  const access = await requireDashboardAccess();
  if (!access.permissions.includes('settings.read')) {
    return (
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-[var(--color-text)]">Delivery Rates</h1>
        <p className="mt-2 text-sm text-[var(--color-text-muted)]">You do not have permission to view delivery settings.</p>
      </div>
    );
  }
  return <DeliveryRatesClient canWrite={access.permissions.includes('settings.write')} />;
}
