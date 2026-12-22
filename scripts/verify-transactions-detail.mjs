// Verifies Payments > Transactions rows link to order detail and that
// transaction/order detail data is tenant-scoped (no cross-tenant leaks).
import { PrismaClient } from '@prisma/client';

const BASE = process.env.API_BASE || 'http://localhost:3200';
const prisma = new PrismaClient();
let failed = false;
const ok = (label, cond, extra = '') => {
  if (cond) console.log(`  PASS  ${label}`);
  else { console.error(`  FAIL  ${label}  ${extra}`); failed = true; }
};

async function req(path, method = 'GET', body, headers = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...headers },
    body: body ? JSON.stringify(body) : undefined,
    redirect: 'manual',
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: res.status, data, text, setCookie: res.headers.get('set-cookie') };
}
function accessCookie(setCookie) { const m = (setCookie || '').match(/shopora_session=([^;]*)/); return m ? `shopora_session=${m[1]}` : ''; }
function cartCookie(setCookie) { const m = (setCookie || '').match(/shopora_cart_session=([^;]*)/); return m ? `shopora_cart_session=${m[1]}` : ''; }
async function register(email, businessName) {
  const r = await req('/api/auth/register', 'POST', { email, password: 'TxDetail123!', firstName: 'Owner', lastName: 'Tx', kind: 'business', businessName });
  return { status: r.status, cookie: accessCookie(r.setCookie) };
}
async function login(email) {
  const r = await req('/api/auth/login', 'POST', { email, password: 'TxDetail123!' });
  return accessCookie(r.setCookie);
}

async function main() {
  console.log('== Transactions detail + isolation ==\n');
  const suffix = Date.now();
  const EMAIL_A = `txd-a-${suffix}@shopora.dev`;
  const EMAIL_B = `txd-b-${suffix}@shopora.dev`;
  const BUS_A = `TxDetail A ${suffix}`;
  const BUS_B = `TxDetail B ${suffix}`;

  console.log('1. Setup two businesses');
  const a = await register(EMAIL_A, BUS_A);
  const b = await register(EMAIL_B, BUS_B);
  ok('store A registered', a.status === 201, `status=${a.status}`);
  ok('store B registered', b.status === 201, `status=${b.status}`);
  const slugOf = async (cookie, cat, color, name) => {
    await req('/api/businesses/me', 'PATCH', { step: 2, name, category: cat }, { cookie });
    const me = await req('/api/businesses/me', 'GET', undefined, { cookie });
    await req('/api/businesses/me', 'PATCH', { step: 3, slug: me.data.slug }, { cookie });
    await req('/api/businesses/me', 'PATCH', { step: 4, brandColor: color }, { cookie });
    const done = await req('/api/businesses/complete', 'POST', undefined, { cookie });
    return done.status === 200 ? me.data.slug : null;
  };
  const slugA = await slugOf(a.cookie, 'Groceries', '#722F37', BUS_A);
  const slugB = await slugOf(b.cookie, 'Fashion', '#0d9488', BUS_B);
  ok('store A onboarded', !!slugA);
  ok('store B onboarded', !!slugB);

  console.log('\n2. Create order + transaction for business A');
  const prodA = await req('/api/products', 'POST', { name: 'TxDetail Tee', price: 5000, status: 'active', stockQuantity: 10 }, { cookie: a.cookie });
  ok('product created', prodA.status === 201, `${prodA.status}`);
  const add = await req(`/api/store/${slugA}/cart`, 'POST', { productId: prodA.data?.id, quantity: 1 });
  const guestCookie = cartCookie(add.setCookie);
  const checkout = await req(`/api/store/${slugA}/checkout`, 'POST', {
    name: 'Tx Customer', email: 'txcust@example.com', phone: '+2348000000001',
    deliveryMethod: 'standard', paymentMethod: 'bank_transfer',
    deliveryAddress: { state: 'Lagos', city: 'Ikeja', address: '1 Allen Ave', landmark: 'Bus stop' },
  }, { cookie: guestCookie });
  ok('checkout 201', checkout.status === 201, `${checkout.status} ${checkout.text}`);
  const orderId = checkout.data?.orderId;
  const order = await prisma.order.findUnique({ where: { id: orderId }, include: { business: true } });
  ok('order exists', !!order);
  // Create a transaction record tied to the order (manual-style) for the detail view.
  const tx = await prisma.transaction.create({
    data: { businessId: order.businessId, orderId: order.id, provider: 'manual', providerRef: `TXREF-${suffix}`, amount: order.total, status: 'success', type: 'payment' },
  });
  ok('transaction created', !!tx.id);

  console.log('\n3. Owner A sees transaction row links and detail payment section');
  const loginA = await login(EMAIL_A);
  const txPage = await req('/payments/transactions', 'GET', undefined, { cookie: loginA });
  ok('transactions page 200', txPage.status === 200, `status=${txPage.status}`);
  const txHtml = txPage.text.replace(/<!-- -->/g, '');
  ok('reference links to order', txHtml.includes(`href="/sales/orders/${orderId}"`) && txHtml.includes(`TXREF-${suffix}`), 'missing ref link');
  ok('order number links to order', txHtml.includes(`>#${order.orderNumber}<`), 'missing order link');

  const detailA = await req(`/sales/orders/${orderId}`, 'GET', undefined, { cookie: loginA });
  ok('order detail 200', detailA.status === 200, `status=${detailA.status}`);
  const html = detailA.text.replace(/<!-- -->/g, '');
  ok('payment section shown', html.includes('Payment records') && html.includes('TXREF-' + suffix), 'missing payment section');
  ok('provider/status/amount shown', html.includes('manual') && html.includes('Success') && html.includes('5,000'), 'missing payment fields');
  ok('buyer info shown', html.includes('Tx Customer') && html.includes('txcust@example.com') && html.includes('+2348000000001'), 'missing buyer');
  ok('delivery info shown', html.includes('Ikeja') && html.includes('1 Allen Ave') && html.includes('Bus stop'), 'missing delivery');
  ok('items shown', html.includes('TxDetail Tee'), 'missing item');

  console.log('\n4. Tenant isolation');
  const loginB = await login(EMAIL_B);
  const detailB = await req(`/sales/orders/${orderId}`, 'GET', undefined, { cookie: loginB });
  ok('owner B cannot see order detail (404)', detailB.status === 404, `status=${detailB.status}`);
  const txPageB = await req('/payments/transactions', 'GET', undefined, { cookie: loginB });
  const txHtmlB = txPageB.text.replace(/<!-- -->/g, '');
  ok('owner B transactions do not contain A reference', !txHtmlB.includes(`TXREF-${suffix}`), 'leaked');
  ok('owner B transactions do not contain A order link', !txHtmlB.includes(`/sales/orders/${orderId}`), 'leaked');

  // DB-level isolation: query as used by getRecentTransactions/getOrderView
  const bBiz = await prisma.business.findFirst({ where: { name: BUS_B } });
  const aBiz = await prisma.business.findFirst({ where: { name: BUS_A } });
  const bTx = await prisma.transaction.findMany({ where: { businessId: bBiz.id, providerRef: `TXREF-${suffix}` } });
  const aOrderFromB = await prisma.order.findFirst({ where: { id: orderId, businessId: bBiz.id } });
  const aTxFromA = await prisma.transaction.findMany({ where: { businessId: aBiz.id, providerRef: `TXREF-${suffix}` } });
  ok('B-scoped tx query returns none', bTx.length === 0, `count=${bTx.length}`);
  ok('B-scoped order query returns none', !aOrderFromB, 'leaked');
  ok('A-scoped tx query returns row', aTxFromA.length === 1, `count=${aTxFromA.length}`);

  console.log('\nCleanup');
  await prisma.transaction.deleteMany({ where: { providerRef: `TXREF-${suffix}` } });
  for (const name of [BUS_A, BUS_B]) {
    const biz = await prisma.business.findFirst({ where: { name } });
    if (!biz) continue;
    await prisma.cartItem.deleteMany({ where: { cart: { businessId: biz.id } } });
    await prisma.cart.deleteMany({ where: { businessId: biz.id } });
    await prisma.orderStatusHistory.deleteMany({ where: { order: { businessId: biz.id } } });
    await prisma.orderItem.deleteMany({ where: { order: { businessId: biz.id } } });
    await prisma.transaction.deleteMany({ where: { businessId: biz.id } });
    await prisma.order.deleteMany({ where: { businessId: biz.id } });
    await prisma.product.deleteMany({ where: { businessId: biz.id } });
    await prisma.businessStaff.deleteMany({ where: { businessId: biz.id } });
    await prisma.business.delete({ where: { id: biz.id } }).catch(() => {});
  }
  await prisma.user.deleteMany({ where: { email: { in: [EMAIL_A, EMAIL_B] } } });
  await prisma.$disconnect();

  if (failed) process.exit(1);
  console.log('\n== ALL TRANSACTION DETAIL CHECKS PASSED ==');
}

main().catch((e) => { console.error(e); process.exit(1); });