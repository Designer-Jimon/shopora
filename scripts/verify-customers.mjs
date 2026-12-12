// Phase C1 E2E — Sales → Customers (derived from orders) + Sales → Transactions.
//
// Covers:
//   • tenant isolation: the same email in two businesses = two customers
//   • case-insensitive grouping (Name@x.com + name@x.com collapse)
//   • paid-only total spent (unpaid orders don't inflate it)
//   • search, sort, pagination, and empty state
//   • 403 for a role without `customers.read` (API), no leak on the page
//   • Sales → Transactions and Payments → Transactions both render real data
//   • dashboard "Total customers" matches the customers list count
//
// Run against a dev server (API_BASE, default http://localhost:3200).

import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { PrismaClient } = require('@prisma/client');
const argon2 = require('argon2');

const BASE = process.env.API_BASE || 'http://localhost:3200';
const prisma = new PrismaClient();

let failed = false;
const ok = (label, cond, extra = '') => {
  if (cond) console.log(`  PASS  ${label}`);
  else {
    console.error(`  FAIL  ${label}  ${extra}`);
    failed = true;
  }
};

async function req(path, method = 'GET', body, headers = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...headers },
    body: body != null ? JSON.stringify(body) : undefined,
    redirect: 'manual',
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: res.status, data, text, location: res.headers.get('location'), setCookie: res.headers.get('setCookie') ?? res.headers.get('set-cookie') };
}

function accessCookie(setCookie) {
  const m = (setCookie || '').match(/shopora_session=([^;]*)/);
  return m ? `shopora_session=${m[1]}` : '';
}

async function register(email, businessName) {
  const r = await req('/api/auth/register', 'POST', {
    email, password: 'C1Passw0rd!', firstName: 'C', lastName: 'One', kind: 'business', businessName,
  });
  return { status: r.status, cookie: accessCookie(r.setCookie) };
}

async function completeOnboarding(cookie, category, color) {
  const auth = { cookie };
  let r = await req('/api/businesses/me', 'PATCH', { step: 2, category }, auth);
  if (r.status !== 200) return { ok: false, stage: 'step2', status: r.status };
  const me = await req('/api/businesses/me', 'GET', undefined, auth);
  r = await req('/api/businesses/me', 'PATCH', { step: 3, slug: me.data.slug }, auth);
  if (r.status !== 200) return { ok: false, stage: 'step3', status: r.status };
  r = await req('/api/businesses/me', 'PATCH', { step: 4, brandColor: color }, auth);
  if (r.status !== 200) return { ok: false, stage: 'step4', status: r.status };
  r = await req('/api/businesses/complete', 'POST', undefined, auth);
  if (r.status !== 200) return { ok: false, stage: 'complete', status: r.status };
  const final = await req('/api/businesses/me', 'GET', undefined, auth);
  return { ok: true, slug: final.data.slug };
}

function totalCustomersFromDashboard(html) {
  const clean = html.replace(/<!-- -->/g, '');
  const idx = clean.indexOf('Total customers');
  if (idx === -1) return null;
  const m = clean.slice(idx).match(/>([\d,]+)</);
  return m ? parseInt(m[1].replace(/,/g, ''), 10) : null;
}

// Insert an order directly so the test can control email casing + paid state.
let orderSeq = 0;
async function insertOrder(businessId, { name, email, phone, total, paid, address, daysAgo }) {
  const created = new Date(Date.now() - (daysAgo ?? 0) * 86400000);
  return prisma.order.create({
    data: {
      businessId,
      orderNumber: String(++orderSeq).padStart(4, '0'),
      status: paid ? 'paid' : 'payment_pending',
      paymentMethod: 'bank_transfer',
      paidAt: paid ? created : null,
      customerName: name,
      customerEmail: email,
      customerPhone: phone ?? null,
      deliveryMethod: address ? 'standard' : 'pickup',
      deliveryAddress: address ?? undefined,
      subtotal: total,
      discountTotal: 0,
      deliveryFee: 0,
      total,
      createdAt: created,
    },
  });
}

async function main() {
  console.log('== Phase C1 customers + transactions E2E ==\n');

  const EMAIL_A = 'c1-owner-a@shopora.dev';
  const EMAIL_B = 'c1-owner-b@shopora.dev';
  const EMAIL_C = 'c1-owner-c@shopora.dev';
  const EMAIL_LIMITED = 'c1-limited@shopora.dev';
  const BUS_A = 'C1 Store A';
  const BUS_B = 'C1 Store B';
  const BUS_C = 'C1 Empty Store';
  const ROLE_LIMITED = 'C1 Limited Role';

  // ---------------------------------------------------------------
  // 1. Cleanup + setup
  // ---------------------------------------------------------------
  console.log('1. Setup (clean prior run, register 3 businesses)');
  const staleNames = [BUS_A, BUS_B, BUS_C];
  const staleBiz = await prisma.business.findMany({ where: { name: { in: staleNames } }, select: { id: true } });
  const staleIds = staleBiz.map((b) => b.id);
  if (staleIds.length) {
    await prisma.transaction.deleteMany({ where: { businessId: { in: staleIds } } });
    await prisma.order.deleteMany({ where: { businessId: { in: staleIds } } });
  }
  const allUsers = [EMAIL_A, EMAIL_B, EMAIL_C, EMAIL_LIMITED];
  await prisma.businessStaff.deleteMany({ where: { user: { email: { in: allUsers } } } });
  await prisma.business.deleteMany({ where: { name: { in: staleNames } } });
  await prisma.user.deleteMany({ where: { email: { in: allUsers } } });
  await prisma.role.deleteMany({ where: { name: ROLE_LIMITED } });

  const a = await register(EMAIL_A, BUS_A);
  const b = await register(EMAIL_B, BUS_B);
  const c = await register(EMAIL_C, BUS_C);
  ok('all 3 businesses registered', a.status === 201 && b.status === 201 && c.status === 201, `${a.status}/${b.status}/${c.status}`);
  const doneA = await completeOnboarding(a.cookie, 'Groceries', '#722F37');
  const doneB = await completeOnboarding(b.cookie, 'Fashion', '#0d9488');
  const doneC = await completeOnboarding(c.cookie, 'Electronics', '#1d4ed8');
  ok('all 3 onboarded', doneA.ok && doneB.ok && doneC.ok, `${JSON.stringify(doneA)} ${JSON.stringify(doneB)} ${JSON.stringify(doneC)}`);

  const bizA = await prisma.business.findUnique({ where: { slug: doneA.slug }, select: { id: true } });
  const bizB = await prisma.business.findUnique({ where: { slug: doneB.slug }, select: { id: true } });
  const bizC = await prisma.business.findUnique({ where: { slug: doneC.slug }, select: { id: true } });
  ok('business ids resolved', !!bizA && !!bizB && !!bizC);

  // ---------------------------------------------------------------
  // 2. Seed orders (direct insert for precise casing / paid state)
  // ---------------------------------------------------------------
  console.log('\n2. Seed orders');
  const addr = { state: 'Lagos', city: 'Ikeja', address: '1 Allen Avenue', landmark: 'Opposite mall' };
  const aPaid = await insertOrder(bizA.id, { name: 'Ada Lovelace', email: 'Name@x.com', phone: '+2348000000001', total: 5000, paid: true, address: addr, daysAgo: 2 });
  const aUnpaid = await insertOrder(bizA.id, { name: 'Ada Lovelace', email: 'name@x.com', total: 3000, paid: false, daysAgo: 1 });
  const aBola = await insertOrder(bizA.id, { name: 'Bola Ahmed', email: 'bola@x.com', phone: '+2348000000002', total: 7000, paid: true, address: addr, daysAgo: 0 });
  const bOrder = await insertOrder(bizB.id, { name: 'Ada (Store B)', email: 'name@x.com', phone: '+2348000000009', total: 9999, paid: true, address: addr, daysAgo: 0 });
  ok('A has 3 orders, B has 1', (await prisma.order.count({ where: { businessId: bizA.id } })) === 3 && (await prisma.order.count({ where: { businessId: bizB.id } })) === 1);

  const authA = { cookie: a.cookie };
  const authB = { cookie: b.cookie };
  const authC = { cookie: c.cookie };

  // ---------------------------------------------------------------
  // 3. Customers API — grouping, totals, paid-only
  // ---------------------------------------------------------------
  console.log('\n3. Customers API (grouping + paid-only totals)');
  const listA = await req('/api/customers', 'GET', undefined, authA);
  ok('GET /api/customers 200 for owner A', listA.status === 200, `status=${listA.status} ${listA.text}`);
  ok('A has 2 distinct customers (case-insensitive collapse)', listA.data?.total === 2, JSON.stringify(listA.data));
  const adaA = listA.data?.customers?.find((x) => x.email === 'name@x.com');
  const bolaA = listA.data?.customers?.find((x) => x.email === 'bola@x.com');
  ok('Ada collapses Name@x.com + name@x.com → email normalised', !!adaA, JSON.stringify(listA.data?.customers));
  ok('Ada order count = 2', adaA?.orderCount === 2, `count=${adaA?.orderCount}`);
  ok('Ada total spent = 5000 (paid only, unpaid 3000 excluded)', adaA?.totalSpent === 5000, `spent=${adaA?.totalSpent}`);
  ok('Bola total spent = 7000', bolaA?.totalSpent === 7000, `spent=${bolaA?.totalSpent}`);
  ok('default sort = most recent (Bola first)', listA.data?.customers?.[0]?.email === 'bola@x.com', JSON.stringify(listA.data?.customers?.map((x) => x.email)));

  // ---------------------------------------------------------------
  // 4. Tenant isolation
  // ---------------------------------------------------------------
  console.log('\n4. Tenant isolation');
  ok('A list contains no Store B customer/amount', listA.text.indexOf('9999') === -1 && listA.text.indexOf('Store B') === -1, listA.text);
  const listB = await req('/api/customers', 'GET', undefined, authB);
  ok('B has 1 customer', listB.data?.total === 1, JSON.stringify(listB.data));
  const bCustomer = listB.data?.customers?.[0];
  ok('B customer is the same email, isolated', bCustomer?.email === 'name@x.com' && bCustomer?.orderCount === 1 && bCustomer?.totalSpent === 9999, JSON.stringify(bCustomer));
  ok('B list does not contain A order numbers', listB.text.indexOf('0001') === -1 && listB.text.indexOf('0003') === -1, listB.text);

  // ---------------------------------------------------------------
  // 5. Search + sort
  // ---------------------------------------------------------------
  console.log('\n5. Search + sort');
  const byName = await req('/api/customers?q=bola', 'GET', undefined, authA);
  ok('search by name → 1 result', byName.data?.total === 1 && byName.data?.customers?.[0]?.email === 'bola@x.com', JSON.stringify(byName.data));
  const byPhone = await req('/api/customers?q=8000000002', 'GET', undefined, authA);
  ok('search by phone → Bola', byPhone.data?.total === 1 && byPhone.data?.customers?.[0]?.email === 'bola@x.com', JSON.stringify(byPhone.data));
  const byEmail = await req('/api/customers?q=name@x', 'GET', undefined, authA);
  ok('search by email → Ada', byEmail.data?.total === 1 && byEmail.data?.customers?.[0]?.email === 'name@x.com', JSON.stringify(byEmail.data));
  const bySpend = await req('/api/customers?sort=spend', 'GET', undefined, authA);
  ok('sort=spend → Bola (7000) before Ada (5000)', bySpend.data?.customers?.[0]?.email === 'bola@x.com' && bySpend.data?.customers?.[1]?.email === 'name@x.com', JSON.stringify(bySpend.data?.customers?.map((x) => [x.email, x.totalSpent])));
  const byOrders = await req('/api/customers?sort=orders', 'GET', undefined, authA);
  ok('sort=orders → Ada (2) first', byOrders.data?.customers?.[0]?.email === 'name@x.com', JSON.stringify(byOrders.data?.customers?.map((x) => [x.email, x.orderCount])));

  // ---------------------------------------------------------------
  // 6. Pagination
  // ---------------------------------------------------------------
  console.log('\n6. Pagination');
  const p1 = await req('/api/customers?pageSize=1&page=1', 'GET', undefined, authA);
  const p2 = await req('/api/customers?pageSize=1&page=2', 'GET', undefined, authA);
  ok('page 1 returns 1 row, total 2', p1.data?.customers?.length === 1 && p1.data?.total === 2, JSON.stringify(p1.data));
  ok('page 2 returns the other row', p2.data?.customers?.length === 1 && p2.data?.customers?.[0]?.ref !== p1.data?.customers?.[0]?.ref, JSON.stringify(p2.data));

  // ---------------------------------------------------------------
  // 7. Empty state (business C, no orders)
  // ---------------------------------------------------------------
  console.log('\n7. Empty state');
  const listC = await req('/api/customers', 'GET', undefined, authC);
  ok('C API total = 0', listC.data?.total === 0, JSON.stringify(listC.data));
  const pageC = await req('/sales/customers', 'GET', undefined, authC);
  ok('C customers page shows empty state', pageC.status === 200 && pageC.text.includes('No customers yet'), `status=${pageC.status}`);

  // ---------------------------------------------------------------
  // 8. Permission 403 (role without customers.read)
  // ---------------------------------------------------------------
  console.log('\n8. Permission gate (403)');
  const ordersRead = await prisma.permission.findUnique({ where: { name: 'orders.read' } });
  const limitedRole = await prisma.role.create({ data: { name: ROLE_LIMITED, description: 'C1 test role', isSystem: false } });
  await prisma.rolePermission.create({ data: { roleId: limitedRole.id, permissionId: ordersRead.id } });
  const limitedHash = await argon2.hash('C1Passw0rd!');
  const limitedUser = await prisma.user.create({ data: { email: EMAIL_LIMITED, passwordHash: limitedHash, firstName: 'Lim', lastName: 'Ited' } });
  await prisma.businessStaff.create({ data: { userId: limitedUser.id, businessId: bizA.id, roleId: limitedRole.id } });

  const limitedLogin = await req('/api/auth/login', 'POST', { email: EMAIL_LIMITED, password: 'C1Passw0rd!' });
  const authLimited = { cookie: accessCookie(limitedLogin.setCookie) };
  ok('limited user can log in', limitedLogin.status === 200 && !!authLimited.cookie, `status=${limitedLogin.status}`);

  const apiForbidden = await req('/api/customers', 'GET', undefined, authLimited);
  ok('GET /api/customers without customers.read → 403', apiForbidden.status === 403, `status=${apiForbidden.status}`);
  const pageForbidden = await req('/sales/customers', 'GET', undefined, authLimited);
  ok('customers page does not leak data to limited user', limitsData(pageForbidden.text), 'leak');
  ok('customers page shows permission notice', pageForbidden.text.includes('permission'), 'missing notice');
  const noAuth = await req('/api/customers', 'GET');
  ok('GET /api/customers unauth → 401', noAuth.status === 401, `status=${noAuth.status}`);

  // ---------------------------------------------------------------
  // 9. Customer detail page (scoped, no cross-tenant totals)
  // ---------------------------------------------------------------
  console.log('\n9. Customer detail');
  const adaRef = listA.data?.customers?.find((x) => x.email === 'name@x.com')?.ref;
  const detailA = await req(`/sales/customers/${adaRef}`, 'GET', undefined, authA);
  ok('detail page 200 for owner A', detailA.status === 200, `status=${detailA.status}`);
  const detailHtml = detailA.text.replace(/<!-- -->/g, '');
  ok('detail shows customer name', detailHtml.includes('Ada Lovelace'), 'missing name');
  ok('detail shows lifetime spent 5,000', detailHtml.includes('5,000'), 'missing spend');
  ok('detail does NOT show Store B spend 9,999', !detailHtml.includes('9,999'), 'cross-tenant leak');
  ok('detail shows A order numbers', detailHtml.includes('#' + aPaid.orderNumber) && detailHtml.includes('#' + aUnpaid.orderNumber), 'missing orders');
  ok('detail shows delivery address', detailHtml.includes('1 Allen Avenue') && detailHtml.includes('Ikeja'), 'missing address');

  // ---------------------------------------------------------------
  // 10. Transactions — Sales and Payments both render real data
  // ---------------------------------------------------------------
  console.log('\n10. Sales/Payments transactions');
  const ref = `c1-ref-${Date.now()}`;
  await prisma.transaction.create({
    data: { businessId: bizA.id, orderId: aPaid.id, provider: 'paystack', providerRef: ref, amount: 5000, status: 'success', type: 'payment' },
  });
  const salesTx = await req('/sales/transactions', 'GET', undefined, authA);
  const payTx = await req('/payments/transactions', 'GET', undefined, authA);
  ok('Sales → Transactions 200', salesTx.status === 200, `status=${salesTx.status}`);
  ok('Payments → Transactions 200', payTx.status === 200, `status=${payTx.status}`);
  ok('Sales → Transactions shows real reference + amount', salesTx.text.includes(ref) && salesTx.text.includes('5,000'), 'missing');
  ok('Payments → Transactions shows the same real reference', payTx.text.includes(ref), 'missing');
  const cTx = await req('/sales/transactions', 'GET', undefined, authC);
  ok('empty transactions state for C', cTx.status === 200 && cTx.text.includes('No transactions yet'), `status=${cTx.status}`);

  // ---------------------------------------------------------------
  // 11. Dashboard "Total customers" matches the list count
  // ---------------------------------------------------------------
  console.log('\n11. Dashboard total customers');
  const dashA = await req('/dashboard', 'GET', undefined, authA);
  const dashCountA = totalCustomersFromDashboard(dashA.text);
  ok('dashboard total customers = API total (2)', dashCountA === listA.data?.total, `dash=${dashCountA} api=${listA.data?.total}`);
  const dashC = await req('/dashboard', 'GET', undefined, authC);
  ok('empty business dashboard total customers = 0', totalCustomersFromDashboard(dashC.text) === 0, `dash=${totalCustomersFromDashboard(dashC.text)}`);

  // ---------------------------------------------------------------
  // Cleanup
  // ---------------------------------------------------------------
  console.log('\nCleanup');
  const ids = [bizA.id, bizB.id, bizC.id];
  await prisma.transaction.deleteMany({ where: { businessId: { in: ids } } });
  await prisma.order.deleteMany({ where: { businessId: { in: ids } } });
  await prisma.businessStaff.deleteMany({ where: { user: { email: { in: allUsers } } } });
  await prisma.business.deleteMany({ where: { name: { in: staleNames } } });
  await prisma.user.deleteMany({ where: { email: { in: allUsers } } });
  await prisma.role.deleteMany({ where: { name: ROLE_LIMITED } });

  console.log(failed ? '\n== SOME CHECKS FAILED ==' : '\n== ALL C1 CHECKS PASSED ==');
}

function limitsData(html) {
  // The permission-denied page must not contain real customer data.
  return !html.includes('bola@x.com') && !html.includes('name@x.com') && !html.includes('Ada Lovelace');
}

main()
  .catch(async (e) => { console.error('crash', e); failed = true; })
  .finally(async () => {
    await prisma.$disconnect();
    if (failed) process.exit(1);
  });
