// Phase 4 HTTP E2E - rich product details + redesigned per-store product page.
// Covers: create/edit details, server validation of specs, sanitization of
// merchant HTML, tabs/specs/more-from-shop/related, tenant isolation, and
// legacy products with empty details.

import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { PrismaClient } = require('@prisma/client');

const BASE = process.env.API_BASE || 'http://localhost:3200';
const EMAILS = { ownerA: 'p4-owner-a@shopora.dev', ownerB: 'p4-owner-b@shopora.dev' };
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
  let data = null; try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: res.status, data, text, setCookie: res.headers.get('set-cookie') };
}

function accessCookie(setCookie) {
  const m = (setCookie || '').match(/shopora_session=([^;]*)/);
  return m ? `shopora_session=${m[1]}` : '';
}

async function register(email, businessName) {
  const r = await req('/api/auth/register', 'POST', {
    email, password: 'Phase4Pass123!', firstName: 'P', lastName: 'Four', kind: 'business', businessName,
  });
  return { status: r.status, cookie: accessCookie(r.setCookie) };
}

async function completeOnboarding(cookie, brandColor) {
  const auth = { cookie };
  let r = await req('/api/businesses/me', 'PATCH', { step: 2, category: 'Fashion' }, auth);
  if (r.status !== 200) return { ok: false, stage: 'step2', status: r.status };
  const me = await req('/api/businesses/me', 'GET', undefined, auth);
  r = await req('/api/businesses/me', 'PATCH', { step: 3, slug: me.data.slug }, auth);
  if (r.status !== 200) return { ok: false, stage: 'step3', status: r.status };
  r = await req('/api/businesses/me', 'PATCH', { step: 4, brandColor }, auth);
  if (r.status !== 200) return { ok: false, stage: 'step4', status: r.status };
  r = await req('/api/businesses/complete', 'POST', undefined, auth);
  if (r.status !== 200) return { ok: false, stage: 'complete', status: r.status };
  const final = await req('/api/businesses/me', 'GET', undefined, auth);
  return { ok: true, slug: final.data.slug };
}

async function main() {
  console.log('== Phase 4 rich product details & product page ==\n');

  console.log('1. Prepare two stores');
  await prisma.product.deleteMany({ where: { business: { name: { in: ['Phase4 Store A', 'Phase4 Store B'] } } } });
  await prisma.category.deleteMany({ where: { business: { name: { in: ['Phase4 Store A', 'Phase4 Store B'] } } } });
  await prisma.businessStaff.deleteMany({ where: { user: { email: { in: Object.values(EMAILS) } } } });
  await prisma.business.deleteMany({ where: { name: { in: ['Phase4 Store A', 'Phase4 Store B'] } } });
  await prisma.user.deleteMany({ where: { email: { in: Object.values(EMAILS) } } });

  const a = await register(EMAILS.ownerA, 'Phase4 Store A');
  ok('store A registered', a.status === 201, `status=${a.status}`);
  const doneA = await completeOnboarding(a.cookie, '#6d28d9');
  ok('store A onboarding complete', doneA.ok, JSON.stringify(doneA));
  const slugA = doneA.slug;

  const b = await register(EMAILS.ownerB, 'Phase4 Store B');
  ok('store B registered', b.status === 201, `status=${b.status}`);
  const doneB = await completeOnboarding(b.cookie, '#0d9488');
  ok('store B onboarding complete', doneB.ok, JSON.stringify(doneB));
  const slugB = doneB.slug;

  const authA = { cookie: a.cookie };
  const authB = { cookie: b.cookie };

  const cat = await req('/api/categories', 'POST', { name: 'Electronics' }, authA);
  ok('store A category created', cat.status === 201, `status=${cat.status}`);

  console.log('\n2. Create product with rich details');
  const richPayload = {
    name: 'Nova Smart Lamp',
    descriptionRich: 'Bright desk lighting.\n- Dimmable\n- USB powered\n<script>alert("xss-description")</script>',
    keyFeatures: ['Dimmable', 'USB powered', 'Compact'],
    specificationsJson: [
      { group: 'General', items: [{ key: 'Brand', value: 'Nova' }, { key: 'Model', value: 'NL-1' }] },
      { group: 'Power', items: [{ key: 'Input', value: '5V USB' }] },
    ],
    brand: 'Nova',
    model: 'NL-1',
    warranty: '12 months',
    whatsInBox: '1 x Lamp, 1 x Cable',
    weight: 1.25,
    price: 15000,
    discountPrice: 12000,
    status: 'active',
    stockQuantity: 10,
    categoryId: cat.data.id,
  };
  const created = await req('/api/products', 'POST', richPayload, authA);
  ok('product created with details', created.status === 201, `status=${created.status} body=${created.text}`);
  const p = created.data;
  ok('keyFeatures stored', Array.isArray(p?.keyFeatures) && p.keyFeatures.length === 3, JSON.stringify(p?.keyFeatures));
  ok('specifications stored as groups', Array.isArray(p?.specifications) && p.specifications.length === 2, JSON.stringify(p?.specifications));
  ok('script tag sanitized on write', !String(p?.descriptionRich ?? '').includes('<script'), JSON.stringify(p?.descriptionRich));
  ok('extra fields stored', p?.model === 'NL-1' && p?.warranty === '12 months' && p?.weight === 1.25, JSON.stringify(p));

  console.log('\n3. Validation of invalid/oversized specs');
  const tooManyGroups = Array.from({ length: 11 }, (_, i) => ({ group: `G${i}`, items: [{ key: 'K', value: 'V' }] }));
  const rGroups = await req(`/api/products/${p.id}`, 'PATCH', { specificationsJson: tooManyGroups }, authA);
  ok('11 specification groups rejected', rGroups.status === 422, `status=${rGroups.status}`);

  const tooManyRows = [{ group: 'General', items: Array.from({ length: 31 }, (_, i) => ({ key: `K${i}`, value: 'V' })) }];
  const rRows = await req(`/api/products/${p.id}`, 'PATCH', { specificationsJson: tooManyRows }, authA);
  ok('31 specification rows rejected', rRows.status === 422, `status=${rRows.status}`);

  const badShape = await req(`/api/products/${p.id}`, 'PATCH', { specificationsJson: [{ group: 'General', items: 'nope' }] }, authA);
  ok('invalid specification shape rejected', badShape.status === 422, `status=${badShape.status}`);

  const tooManyFeatures = await req(`/api/products/${p.id}`, 'PATCH', { keyFeatures: Array.from({ length: 11 }, (_, i) => `Feature ${i}`) }, authA);
  ok('11 key features rejected', tooManyFeatures.status === 422, `status=${tooManyFeatures.status}`);

  console.log('\n4. Edit details');
  const edited = await req(`/api/products/${p.id}`, 'PATCH', {
    descriptionRich: 'Updated info.\n- Fresh bullet\n<img src=x onerror=alert("xss-attr")>Safe text',
    keyFeatures: ['Updated feature'],
    specificationsJson: [{ group: 'General', items: [{ key: 'Brand', value: 'Nova' }, { key: 'Color', value: 'White' }] }],
    model: 'NL-2',
    warranty: '24 months',
  }, authA);
  ok('details edited', edited.status === 200, `status=${edited.status} body=${edited.text}`);
  ok('edit rejects/sanitizes HTML tags', !String(edited.data?.descriptionRich ?? '').includes('<img'), JSON.stringify(edited.data?.descriptionRich));
  ok('edit stored updated model', edited.data?.model === 'NL-2');
  ok('edit stored updated specs', edited.data?.specifications?.[0]?.items?.length === 2, JSON.stringify(edited.data?.specifications));

  console.log('\n5. Other active products + legacy product + store B product');
  const siblingA = await req('/api/products', 'POST', { name: 'Nova Desk Stand', price: 4000, status: 'active', categoryId: cat.data.id, stockQuantity: 5 }, authA);
  ok('same-category sibling created', siblingA.status === 201, `status=${siblingA.status}`);
  const otherA = await req('/api/products', 'POST', { name: 'Nova Cable Kit', price: 2500, status: 'active', stockQuantity: 5 }, authA);
  ok('other-category product created', otherA.status === 201, `status=${otherA.status}`);
  const legacy = await req('/api/products', 'POST', { name: 'Legacy Basic Item', price: 900, status: 'active', stockQuantity: 3 }, authA);
  ok('legacy product (no details) created', legacy.status === 201, `status=${legacy.status}`);
  const foreign = await req('/api/products', 'POST', { name: 'Foreign Store Secret Lamp', price: 9999, status: 'active', stockQuantity: 3 }, authB);
  ok('store B product created', foreign.status === 201, `status=${foreign.status}`);

  console.log('\n6. Product page - tabs, specs, seller, more-from-shop, related, security');
  const detail = await req(`/${slugA}/products/${p.slug}`);
  ok('product page 200', detail.status === 200, `status=${detail.status}`);
  ok('shows Product Details tab', detail.text.includes('Product Details'));
  ok('shows Specifications tab', detail.text.includes('Specifications'));
  ok('Feedback tab hidden until reviews exist', !detail.text.includes('>Feedback<'));
  ok('shows delivery panel', detail.text.includes('Delivery estimate') && detail.text.includes('Select a state'));
  ok('shows seller card with shop name + link', detail.text.includes('Sold by') && detail.text.includes('Phase4 Store A') && detail.text.includes(`href="/${slugA}"`));
  ok('shows key feature text', detail.text.includes('Updated feature'));
  ok('shows spec group and rows', detail.text.includes('General') && detail.text.includes('Brand') && detail.text.includes('Color'));
  ok('shows more-from-shop section', detail.text.includes('More from this shop') && detail.text.includes('Nova Desk Stand'));
  ok('shows related products section', detail.text.includes('Related products') && detail.text.includes('Nova Desk Stand'));
  ok('does not render script tag or xss payload',
    !detail.text.includes('<script>alert(') && !detail.text.includes('xss-description') && !detail.text.includes('onerror=') && !detail.text.includes('&lt;script&gt;'),
    'html xss');
  ok('does not show store B product', !detail.text.includes('Foreign Store Secret Lamp'));

  console.log('\n7. Legacy product without details still renders');
  const legacyPage = await req(`/${slugA}/products/${legacy.data.slug}`);
  ok('legacy product page 200', legacyPage.status === 200, `status=${legacyPage.status}`);
  ok('legacy shows name, tabs and specs section', legacyPage.text.includes('Legacy Basic Item') && legacyPage.text.includes('Product Details') && legacyPage.text.includes('Specifications'));
  ok('legacy does not show store B product', !legacyPage.text.includes('Foreign Store Secret Lamp'));

  console.log('\n8. Audit log written');
  const audit = await prisma.auditLog.findMany({ where: { businessId: (await prisma.business.findUnique({ where: { slug: slugA }, select: { id: true } })).id, action: { in: ['product.create', 'product.update'] } } });
  ok('product create/update audit rows exist', audit.length >= 2, `count=${audit.length}`);

  console.log('\nCleanup');
  await prisma.product.deleteMany({ where: { business: { name: { in: ['Phase4 Store A', 'Phase4 Store B'] } } } });
  await prisma.category.deleteMany({ where: { business: { name: { in: ['Phase4 Store A', 'Phase4 Store B'] } } } });
  await prisma.businessStaff.deleteMany({ where: { user: { email: { in: Object.values(EMAILS) } } } });
  await prisma.business.deleteMany({ where: { name: { in: ['Phase4 Store A', 'Phase4 Store B'] } } });
  await prisma.user.deleteMany({ where: { email: { in: Object.values(EMAILS) } } });

  console.log('\n' + (failed ? '== SOME CHECKS FAILED ==' : '== ALL PHASE 4 PRODUCT DETAILS CHECKS PASSED =='));
  await prisma.$disconnect();
  if (failed) process.exit(1);
}

main().catch(async (e) => { console.error('crash', e); await prisma.$disconnect(); process.exit(1); });
