import { requireDashboardAccess } from '@/lib/dashboard';
import { getRecentTransactions } from '@/lib/transactions';
import TransactionsView from '../../_components/transactions/TransactionsView';

// Sales → Transactions renders the SAME real data as Payments → Transactions
// (shared query + shared view). Both nav entries are first-class; no redirect.
export const dynamic = 'force-dynamic';

export default async function SalesTransactionsPage() {
  const access = await requireDashboardAccess();
  const transactions = await getRecentTransactions(access.businessId);
  return <TransactionsView transactions={transactions} />;
}
