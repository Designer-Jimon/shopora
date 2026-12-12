import { requireDashboardAccess } from '@/lib/dashboard';
import { getRecentTransactions } from '@/lib/transactions';
import TransactionsView from '../../_components/transactions/TransactionsView';

export const dynamic = 'force-dynamic';

export default async function PaymentsTransactionsPage() {
  const access = await requireDashboardAccess();
  const transactions = await getRecentTransactions(access.businessId);
  return <TransactionsView transactions={transactions} />;
}
