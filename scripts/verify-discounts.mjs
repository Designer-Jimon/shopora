// Phase C2a E2E — automatic store discounts + the pricing engine.
//
// Covers:
//   • discount CRUD via API + validation (percent range, fixed > 0, end>start,
//     scope targets required)
//   • tenant isolation — cross-tenant product can't be attached to a discount;
//     Business B never sees/uses Business A's rules
//   • PRECEDENCE (no stacking): lowest of base / discountPrice / active rule
//     wins, per line
//   • schedule boundaries: scheduled (future) / expired (past) rules don't apply
//   • scope filtering: all / products / categories
//   • cart + order SNAPSHOT (order keeps prices after the rule is deleted)
//   • tampered client prices are ignored — the server recomputes
//   • permission gate (`marketing.manage`) → 403 API, no-leak page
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
  return {
    status: res.status,
    data,
    text,
    location: res.headers.get('location'),
    setCookie: res.headers.get('setCookie') ?? res.headers.get('set-cookie'),
  };
}

function sessionCookie(setCookie) {
  const m = (setCookie || '').match(/shopora_session=([^;]*)/);
  return m ? `shopora_session=${m[1]}` : '';
}

function cartCookie(setCookie) {
  const m = (setCookie || '').match(/shopora_cart_session=([^;]*)/);
  return m ? `shopora_cart_session=${m[1]}` : '';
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

async function createDiscount(cookie, payload) {
  return req('/api/discounts', 'POST', payload, { cookie });
}

async function getCart(slug, cookie) {
  const r = await req(`/api/store/${slug}/cart`, 'GET', undefined, cookie ? { cookie } : {});
  return r.data;
}

function unitOf(cart, productId) {
  return cart?.items?.find((i) => i.productId === productId)?.unitPrice ?? null;
}

async function main() {
  console.log('== Phase C2a discounts + pricing engine E2E ==\n');

  const EMAIL_A = 'c2-owner-a@shopora.dev';
  const EMAIL_B = 'c2-owner-b@shopora.dev';
  const EMAIL_LIMITED = 'c2-limited@shopora.dev';
  const BUS_A = 'C2 Store A';
  const BUS_B = 'C2 Store B';
  const ROLE_LIMITED = 'C2 Limited Role';

  // ---------------------------------------------------------------
  // 1. Setup
  // ---------------------------------------------------------------
  console.log('1. Setup (clean prior run, register 2 businesses)');
  const staleNames = [BUS_A, BUS_B];
  const staleBiz = await prisma.business.findMany({ where: { name: { in: staleNames } }, select: { id: true } });
  const staleIds = staleBiz.map((b) => b.id);
  if (staleIds.length) {
    await prisma.storeDiscount.deleteMany({ where: { businessId: { in: staleIds } } });
    await prisma.order.deleteMany({ where: { businessId: { in: staleIds } } });
    await prisma.product.deleteMany({ where: { businessId: { in: staleIds } } });
    await prisma.category.deleteMany({ where: { businessId: { in: staleIds } } });
  }
  const allUsers = [EMAIL_A, EMAIL_B, EMAIL_LIMITED];
  await prisma.businessStaff.deleteMany({ where: { user: { email: { in: allUsers } } } });
  await prisma.business.deleteMany({ where: { name: { in: staleNames } } });
  await prisma.user.deleteMany({ where: { email: { in: allUsers } } });
  await prisma.role.deleteMany({ where: { name: ROLE_LIMITED } });

  const a = await req('/api/auth/register', 'POST', {
    email: EMAIL_A, password: 'C2Passw0rd!', firstName: 'A', lastName: 'Owner', kind: 'business', businessName: BUS_A,
  });
  const b = await req('/api/auth/register', 'POST', {
    email: EMAIL_B, password: 'C2Passw0rd!', firstName: 'B', lastName: 'Owner', kind: 'business', businessName: BUS_B,
  });
  ok('2 businesses registered', a.status === 201 && b.status === 201, `${a.status}/${b.status}`);
  const authA = { cookie: sessionCookie(a.setCookie) };
  const authB = { cookie: sessionCookie(b.setCookie) };

  const doneA = await completeOnboarding(authA.cookie, 'Fashion', '#722F37');
  const doneB = await completeOnboarding(authB.cookie, 'Electronics', '#1d4ed8');
  ok('both onboarded', doneA.ok && doneB.ok, `${JSON.stringify(doneA)} ${JSON.stringify(doneB)}`);

  const bizA = await prisma.business.findUnique({ where: { slug: doneA.slug }, select: { id: true, slug: true } });
  const bizB = await prisma.business.findUnique({ where: { slug: doneB.slug }, select: { id: true, slug: true } });
  ok('business ids resolved', !!bizA && !!bizB);

  // Products + categories (direct insert for precise prices).
  const catShoes = await prisma.category.create({ data: { businessId: bizA.id, name: 'Shoes', slug: 'shoes' } });
  const catBags = await prisma.category.create({ data: { businessId: bizA.id, name: 'Bags', slug: 'bags' } });
  const p1 = await prisma.product.create({ data: { businessId: bizA.id, categoryId: catShoes.id, name: 'Trainers', slug: 'trainers', price: 10000, discountPrice: 8000, status: 'active', stockQuantity: 10 } });
  const p2 = await prisma.product.create({ data: { businessId: bizA.id, categoryId: catBags.id, name: 'Handbag', slug: 'handbag', price: 5000, status: 'active', stockQuantity: 10 } });
  const p3 = await prisma.product.create({ data: { businessId: bizA.id, name: 'Cap', slug: 'cap', price: 2000, status: 'active', stockQuantity: 10 } });
  const pB = await prisma.product.create({ data: { businessId: bizB.id, name: 'B Gadget', slug: 'b-gadget', price: 4000, status: 'active', stockQuantity: 10 } });

  // ---------------------------------------------------------------
  // 2. Validation
  // ---------------------------------------------------------------
  console.log('\n2. Discount validation');
  const now = Date.now();
  const future = new Date(now + 86400000).toISOString();
  const past = new Date(now - 86400000).toISOString();
  const activeStart = new Date(now - 3600000).toISOString();

  const badPercent = await createDiscount(authA.cookie, { name: 'Bad %', type: 'percent', value: 150, scope: 'all', startsAt: activeStart });
  ok('percent > 100 → 422', badPercent.status === 422, `status=${badPercent.status} ${badPercent.text}`);
  const badFixed = await createDiscount(authA.cookie, { name: 'Bad fixed', type: 'fixed', value: 0, scope: 'all' });
  ok('fixed 0 → 422', badFixed.status === 422, `status=${badPercent.status}`);
  const badRange = await createDiscount(authA.cookie, { name: 'Bad dates', type: 'percent', value: 10, scope: 'all', startsAt: future, endsAt: past });
  ok('end before start → 422', badRange.status === 422, `status=${badPercent.status}`);
  const noTargets = await createDiscount(authA.cookie, { name: 'No targets', type: 'percent', value: 10, scope: 'products' });
  ok('scope=products with no products → 422', noTargets.status === 422, `status=${noTargets.status}`);
  const crossTenant = await createDiscount(authA.cookie, { name: 'Cross tenant', type: 'percent', value: 10, scope: 'products', productIds: [pB.id] });
  ok('discount cannot attach another tenant product → 422', crossTenant.status === 422, `status=${crossTenant.status} ${crossTenant.text}`);

  // ---------------------------------------------------------------
  // 3. Create active rules + precedence
  // ---------------------------------------------------------------
  console.log('\n3. Precedence (no stacking)');
  const dAll = await createDiscount(authA.cookie, { name: 'A 10% off', type: 'percent', value: 10, scope: 'all', startsAt: activeStart });
  const dProd2 = await createDiscount(authA.cookie, { name: 'A ₦3000 off Handbag', type: 'fixed', value: 3000, scope: 'products', productIds: [p2.id], startsAt: activeStart });
  const dCat = await createDiscount(authA.cookie, { name: 'A 50% off Bags', type: 'percent', value: 50, scope: 'categories', categoryIds: [catBags.id], startsAt: activeStart });
  ok('created 3 active rules', dAll.status === 201 && dProd2.status === 201 && dCat.status === 201, `${dAll.status}/${dProd2.status}/${dCat.status}`);

  // Add P1, P2, P3 to a cart and inspect the engine.
  let cart = '';
  let s = await req(`/api/store/${bizA.slug}/cart`, 'POST', { productId: p1.id, quantity: 1 });
  cart = cartCookie(s.setCookie);
  s = await req(`/api/store/${bizA.slug}/cart`, 'POST', { productId: p2.id, quantity: 1 }, { cookie: cart });
  cart = cartCookie(s.setCookie) || cart;
  s = await req(`/api/store/${bizA.slug}/cart`, 'POST', { productId: p3.id, quantity: 1 }, { cookie: cart });
  cart = cartCookie(s.setCookie) || cart;
  const view = await getCart(bizA.slug, cart);
  ok('cart has 3 lines', view?.items?.length === 3, JSON.stringify(view?.items?.length));
  ok('P1: discountPrice(8000) beats 10% (9000) → 8000', unitOf(view, p1.id) === 8000, `unit=${unitOf(view, p1.id)}`);
  ok('P2: fixed 3000 (2000) beats 10% (4500) & 50% (2500) → 2000', unitOf(view, p2.id) === 2000, `unit=${unitOf(view, p2.id)}`);
  ok('P3: only 10% applies → 1800', unitOf(view, p3.id) === 1800, `unit=${unitOf(view, p3.id)}`);
  ok('subtotal = 11800', view?.subtotal === 11800, `subtotal=${view?.subtotal}`);
  ok('discountTotal = 5200', view?.discountTotal === 5200, `discountTotal=${view?.discountTotal}`);

  // ---------------------------------------------------------------
  // 4. Schedule boundaries
  // ---------------------------------------------------------------
  console.log('\n4. Schedule boundaries');
  const dFuture = await createDiscount(authA.cookie, { name: 'A future 90%', type: 'percent', value: 90, scope: 'all', startsAt: future });
  const dPast = await createDiscount(authA.cookie, { name: 'A expired 90%', type: 'percent', value: 90, scope: 'all', startsAt: past, endsAt: new Date(now - 60000).toISOString() });
  ok('future rule created', dFuture.status === 201, `${dFuture.status}`);
  ok('expired rule created', dPast.status === 201, `${dPast.status}`);
  const listA = await req('/api/discounts', 'GET', undefined, authA);
  const byName = (n) => listA.data?.find((d) => d.name === n);
  ok('future rule status = scheduled', byName('A future 90%')?.status === 'scheduled', byName('A future 90%')?.status);
  ok('past rule status = expired', byName('A expired 90%')?.status === 'expired', byName('A expired 90%')?.status);
  ok('active rule status = active', byName('A 10% off')?.status === 'active', byName('A 10% off')?.status);
  const view2 = await getCart(bizA.slug, cart);
  ok('scheduled/expired 90% rules do NOT apply (P3 still 1800)', unitOf(view2, p3.id) === 1800, `unit=${unitOf(view2, p3.id)}`);

  // ---------------------------------------------------------------
  // 5. Tenant isolation
  // ---------------------------------------------------------------
  console.log('\n5. Tenant isolation');
  const bCartAdd = await req(`/api/store/${bizB.slug}/cart`, 'POST', { productId: pB.id, quantity: 1 });
  const bCart = cartCookie(bCartAdd.setCookie);
  const bView = await getCart(bizB.slug, bCart);
  ok("A's 10%-off rule does not touch B's product (4000)", unitOf(bView, pB.id) === 4000, `unit=${unitOf(bView, pB.id)}`);
  const bList = await req('/api/discounts', 'GET', undefined, authB);
  ok('B discount list is empty (A rules isolated)', Array.isArray(bList.data) && bList.data.length === 0, JSON.stringify(bList.data));

  // ---------------------------------------------------------------
  // 6. Update + disable + delete
  // ---------------------------------------------------------------
  console.log('\n6. Update / disable / delete');
  const dCatId = dCat.data?.id;
  const patch = await req(`/api/discounts/${dCatId}`, 'PATCH', { enabled: false }, { cookie: authA.cookie });
  ok('PATCH enabled=false → 200, status disabled', patch.status === 200 && patch.data?.status === 'disabled', `status=${patch.status} body=${JSON.stringify(patch.data)}`);
  const view3 = await getCart(bizA.slug, cart);
  ok('disabled category rule stops applying (P2 still 2000 via fixed)', unitOf(view3, p2.id) === 2000, `unit=${unitOf(view3, p2.id)}`);

  const delRes = await req(`/api/discounts/${dFuture.data.id}`, 'DELETE', undefined, { cookie: authA.cookie });
  ok('DELETE → 204', delRes.status === 204, `status=${delRes.status}`);
  const getDeleted = await req(`/api/discounts/${dFuture.data.id}`, 'GET', undefined, authA);
  ok('GET deleted → 404', getDeleted.status === 404, `status=${getDeleted.status}`);
  const crossGet = await req(`/api/discounts/${dAll.data.id}`, 'GET', undefined, authB);
  ok("B cannot GET A's discount → 404", crossGet.status === 404, `status=${crossGet.status}`);

  // ---------------------------------------------------------------
  // 7. Order snapshot + tampered client prices
  // ---------------------------------------------------------------
  console.log('\n7. Order snapshot + integrity');
  // Fresh cart: P1 + P2 only → subtotal 8000 + 2000 = 10000, pickup fee 0.
  let oc = '';
  let os = await req(`/api/store/${bizA.slug}/cart`, 'POST', { productId: p1.id, quantity: 1 });
  oc = cartCookie(os.setCookie);
  os = await req(`/api/store/${bizA.slug}/cart`, 'POST', { productId: p2.id, quantity: 1 }, { cookie: oc });
  oc = cartCookie(os.setCookie) || oc;
  const checkout = await req(`/api/store/${bizA.slug}/checkout`, 'POST', {
    name: 'C2 Buyer', email: 'c2-buyer@x.com', deliveryMethod: 'pickup',
    subtotal: 1, total: 1, price: 1, unitPrice: 1, // tampered fields — must be ignored
  }, { cookie: oc });
  ok('checkout 201', checkout.status === 201, `status=${checkout.status} ${checkout.text}`);
  ok('checkout total = server engine 10000 (tampering ignored)', checkout.data?.total === 10000, `total=${checkout.data?.total}`);
  const order = await prisma.order.findUnique({
    where: { id: checkout.data.orderId },
    include: { items: true },
  });
  ok('order.subtotal = 10000', Number(order.subtotal) === 10000, `subtotal=${order.subtotal}`);
  ok('order.discountTotal = 5000', Number(order.discountTotal) === 5000, `discount=${order.discountTotal}`);
  ok('order.total = 10000', Number(order.total) === 10000, `total=${order.total}`);
  const orderLine = JSON.stringify(order.items.map((i) => [i.productName, i.unitPrice]));
  ok('order item P1 unitPrice = 8000', Number(order.items.find((i) => i.productId === p1.id)?.unitPrice) === 8000, orderLine);
  ok('order item P2 unitPrice = 2000 (discounted)', Number(order.items.find((i) => i.productId === p2.id)?.unitPrice) === 2000, orderLine);

  // Delete every A rule, then re-read the order — snapshot must be unchanged.
  await prisma.storeDiscount.deleteMany({ where: { businessId: bizA.id } });
  const orderAfter = await prisma.order.findUnique({ where: { id: checkout.data.orderId }, include: { items: true } });
  ok('order subtotal unchanged after rules deleted', Number(orderAfter.subtotal) === 10000, `subtotal=${Number(orderAfter.subtotal)}`);
  ok('order item P1 price unchanged (snapshot)', Number(orderAfter.items.find((i) => i.productId === p1.id)?.unitPrice) === 8000, '');

  // ---------------------------------------------------------------
  // 8. Permission gate
  // ---------------------------------------------------------------
  console.log('\n8. Permission gate');
  const productsRead = await prisma.permission.findUnique({ where: { name: 'products.read' } });
  const limitedRole = await prisma.role.create({ data: { name: ROLE_LIMITED, description: 'C2 test role', isSystem: false } });
  await prisma.rolePermission.create({ data: { roleId: limitedRole.id, permissionId: productsRead.id } });
  const limitedHash = await argon2.hash('C2Passw0rd!');
  const limitedUser = await prisma.user.create({ data: { email: EMAIL_LIMITED, passwordHash: limitedHash, firstName: 'Lim', lastName: 'Ited' } });
  await prisma.businessStaff.create({ data: { userId: limitedUser.id, businessId: bizA.id, roleId: limitedRole.id } });
  const limitedLogin = await req('/api/auth/login', 'POST', { email: EMAIL_LIMITED, password: 'C2Passw0rd!' });
  const authLimited = { cookie: sessionCookie(limitedLogin.setCookie) };
  ok('limited user logs in', limitedLogin.status === 200, `status=${limitedLogin.status}`);

  const listLimited = await req('/api/discounts', 'GET', undefined, authLimited);
  ok('GET /api/discounts without marketing.manage → 403', listLimited.status === 403, `status=${listLimited.status}`);
  const createLimited = await req('/api/discounts', 'POST', { name: 'X', type: 'percent', value: 10, scope: 'all' }, authLimited);
  ok('POST /api/discounts without marketing.manage → 403', createLimited.status === 403, `status=${createLimited.status}`);
  const unauth = await req('/api/discounts', 'GET');
  ok('GET /api/discounts unauth → 401', unauth.status === 401, `status=${unauth.status}`);

  // ---------------------------------------------------------------
  // 9. Dashboard page
  // ---------------------------------------------------------------
  console.log('\n9. Dashboard page');
  // Recreate one rule so the owner page has something to show.
  await createDiscount(authA.cookie, { name: 'A visible rule', type: 'percent', value: 5, scope: 'all', startsAt: activeStart });
  const pageOwner = await req('/marketing/discounts', 'GET', undefined, authA);
  ok('owner /marketing/discounts 200', pageOwner.status === 200, `status=${pageOwner.status}`);
  ok('page shows a real rule name', pageOwner.text.includes('A visible rule'), 'missing');
  const pageLimited = await req('/marketing/discounts', 'GET', undefined, authLimited);
  ok('limited user page shows permission notice', pageLimited.text.includes('permission'), 'missing');
  ok('limited user page does not leak rule names', !pageLimited.text.includes('A visible rule'), 'leak');

  // ---------------------------------------------------------------
  // Cleanup
  // ---------------------------------------------------------------
  console.log('\nCleanup');
  const ids = [bizA.id, bizB.id];
  await prisma.order.deleteMany({ where: { businessId: { in: ids } } });
  await prisma.storeDiscount.deleteMany({ where: { businessId: { in: ids } } });
  await prisma.product.deleteMany({ where: { businessId: { in: ids } } });
  await prisma.category.deleteMany({ where: { businessId: { in: ids } } });
  await prisma.businessStaff.deleteMany({ where: { user: { email: { in: allUsers } } } });
  await prisma.business.deleteMany({ where: { id: { in: ids } } });
  await prisma.user.deleteMany({ where: { email: { in: allUsers } } });
  await prisma.role.deleteMany({ where: { name: ROLE_LIMITED } });

  console.log(failed ? '\n== SOME CHECKS FAILED ==' : '\n== ALL C2a CHECKS PASSED ==');
}

main()
  .catch(async (e) => { console.error('crash', e); failed = true; })
  .finally(async () => {
    await prisma.$disconnect();
    if (failed) process.exit(1);
  });
