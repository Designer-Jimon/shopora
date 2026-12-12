import { redirect } from 'next/navigation';
import { requireDashboardAccess } from '@/lib/dashboard';
import { buildDashboardNav } from '@/lib/dashboard-nav';

export default async function MarketingLanding() {
  const access = await requireDashboardAccess();
  const nav = buildDashboardNav(access.businessRole, access.permissions);
  const section = nav.find((s) => s.href === '/marketing');
  redirect(section?.children[0]?.href ?? '/dashboard');
}