// Phase 0/1 verification: reserved slugs + delivery quote resolver + checkout enforcement.
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { PrismaClient } = require('@prisma/client');

const BASE = process.env.API_BASE || 'http://localhost:3200';
const EMAILS = { ownerA: 'p1d-owner-a@shopora.dev', ownerB: 'p1d-owner-b@shopora.dev' };
const prisma = new PrismaClient();
let failed = false;
const ok = (label, cond, extra = '') => { if (cond) console.log(`  PASS  ${label}`); else { console.error(`  FAIL  ${label}  ${extra}`); failed = true; } };

async function req(path, method='GET', body, headers={}) {
  const res = await fetch(BASE + path, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined, redirect: 'manual' });
  const text = await res.text(); let data=null; try{ data = text ? JSON.parse(text): null; } catch { data=text; }
  return { status: res.status, data, text, setCookie: res.headers.get('set-cookie'), location: res.headers.get('location') };
}
function accessCookie(setCookie){ const m=(setCookie||'').match(/shopora_session=([^;]*)/); return m?`shopora_session=${m[1]}`:''; }
function cartCookie(setCookie){ const m=(setCookie||'').match(/shopora_cart_session=([^;]*)/); return m?`shopora_cart_session=${m[1]}`:''; }
async function register(email, businessName){ const r=await req('/api/auth/register','POST',{email,password:'Phase1DPass123!',firstName:'P',lastName:'One',kind:'business',businessName}); return {status:r.status,cookie:accessCookie(r.setCookie)}; }
async function completeOnboarding(cookie){ const auth={cookie}; let r=await req('/api/businesses/me','PATCH',{step:2,category:'Fashion'},auth); if(r.status!==200) return {ok:false,stage:'step2',status:r.status}; const me=await req('/api/businesses/me','GET',undefined,auth); r=await req('/api/businesses/me','PATCH',{step:3,slug:me.data.slug},auth); if(r.status!==200) return {ok:false,stage:'step3',status:r.status}; r=await req('/api/businesses/me','PATCH',{step:4,brandColor:'#0d9488'},auth); if(r.status!==200) return {ok:false,stage:'step4',status:r.status}; r=await req('/api/businesses/complete','POST',undefined,auth); if(r.status!==200) return {ok:false,stage:'complete',status:r.status}; const final=await req('/api/businesses/me','GET',undefined,auth); return {ok:true,slug:final.data.slug}; }

async function main(){
  console.log('== Phase 0/1 delivery + reserved slugs ==\n');

  // reserved slug checks
  console.log('1. Reserved slugs');
  const reserved = await req('/api/businesses/check-slug?slug=admin');
  ok('reserved slug admin rejected as unavailable', reserved.status===200 && reserved.data?.available===false && reserved.data?.reserved===true, JSON.stringify(reserved.data));
  const reservedCase = await req('/api/businesses/check-slug?slug=Cart');
  ok('reserved slug case-insensitive', reservedCase.status===200 && reservedCase.data?.available===false, JSON.stringify(reservedCase.data));
  const reservedSuggest = await req('/api/businesses/suggest-slug','POST',{name:'Admin'});
  ok('suggest-slug avoids reserved base', reservedSuggest.status===200 && String(reservedSuggest.data?.slug||'').toLowerCase() !== 'admin', JSON.stringify(reservedSuggest.data));

  // cleanup
  const names = ['Phase1D Store A','Phase1D Store B'];
  const stale = await prisma.business.findMany({ where: { name: { in: names } }, select: { id:true } });
  const staleIds = stale.map(b=>b.id);
  if (staleIds.length) {
    await prisma.orderItem.deleteMany({ where: { order: { businessId: { in: staleIds } } } });
    await prisma.orderStatusHistory.deleteMany({ where: { order: { businessId: { in: staleIds } } } });
    await prisma.order.deleteMany({ where: { businessId: { in: staleIds } } });
    await prisma.cartItem.deleteMany({ where: { cart: { businessId: { in: staleIds } } } });
    await prisma.cart.deleteMany({ where: { businessId: { in: staleIds } } });
    await prisma.deliveryRate.deleteMany({ where: { businessId: { in: staleIds } } });
    await prisma.deliveryZone.deleteMany({ where: { businessId: { in: staleIds } } });
  }
  await prisma.businessStaff.deleteMany({ where: { user: { email: { in: Object.values(EMAILS) } } } });
  await prisma.business.deleteMany({ where: { name: { in: names } } });
  await prisma.user.deleteMany({ where: { email: { in: Object.values(EMAILS) } } });

  console.log('\n2. Setup stores');
  const a = await register(EMAILS.ownerA,'Phase1D Store A');
  const b = await register(EMAILS.ownerB,'Phase1D Store B');
  ok('store A registered', a.status===201, `status=${a.status}`);
  ok('store B registered', b.status===201, `status=${b.status}`);
  const doneA = await completeOnboarding(a.cookie);
  const doneB = await completeOnboarding(b.cookie);
  ok('store A onboarding complete', doneA.ok, JSON.stringify(doneA));
  ok('store B onboarding complete', doneB.ok, JSON.stringify(doneB));
  const slugA = doneA.slug; const slugB = doneB.slug;
  const authA = { cookie: a.cookie }; const authB = { cookie: b.cookie };

  // create products
  const pA = await req('/api/products','POST',{name:'Phase1D Tee A', price:5000, status:'active', stockQuantity:10}, authA);
  const pB = await req('/api/products','POST',{name:'Phase1D Tee B', price:7000, status:'active', stockQuantity:10}, authB);
  ok('product A created', pA.status===201, pA.text);
  ok('product B created', pB.status===201, pB.text);

  console.log('\n3. Flat legacy fallback');
  const flatQuote = await req(`/api/store/${slugA}/delivery-quote?method=standard&state=LAGOS`);
  ok('flat mode returns deliverable quote', flatQuote.status===200 && flatQuote.data?.quote?.deliverable===true, JSON.stringify(flatQuote.data));
  ok('flat mode uses legacy fee 1500', flatQuote.data?.quote?.fee===1500, JSON.stringify(flatQuote.data));
  ok('flat mode source flat', flatQuote.data?.quote?.source==='flat', JSON.stringify(flatQuote.data));

  console.log('\n4. Per-state rates + isolation');
  const putA = await req('/api/settings/delivery-rates','PUT',{
    mode:'per_state',
    defaultFee:null,
    zones:[
      { stateCode:'LAGOS', isActive:true, rates:[{ methodId:'standard', fee:2500, minDays:1, maxDays:3, isActive:true }, { methodId:'express', fee:5000, minDays:0, maxDays:1, isActive:true }] },
      { stateCode:'FCT', isActive:false, rates:[{ methodId:'standard', fee:4000, isActive:true }, { methodId:'express', fee:7000, isActive:true }] }
    ]
  }, authA);
  ok('store A saves per-state rates', putA.status===200, putA.text);

  const qLagos = await req(`/api/store/${slugA}/delivery-quote?method=standard&state=LAGOS`);
  ok('Lagos deliverable', qLagos.data?.quote?.deliverable===true && qLagos.data?.quote?.fee===2500, JSON.stringify(qLagos.data));
  const qExpress = await req(`/api/store/${slugA}/delivery-quote?method=express&state=LAGOS`);
  ok('express fee per state', qExpress.data?.quote?.deliverable===true && qExpress.data?.quote?.fee===5000, JSON.stringify(qExpress.data));
  const qFct = await req(`/api/store/${slugA}/delivery-quote?method=standard&state=FCT`);
  ok('disabled state undeliverable', qFct.data?.quote?.deliverable===false, JSON.stringify(qFct.data));
  const qUnknown = await req(`/api/store/${slugA}/delivery-quote?method=standard&state=KANO`);
  ok('unlisted state undeliverable', qUnknown.data?.quote?.deliverable===false, JSON.stringify(qUnknown.data));
  const qPickup = await req(`/api/store/${slugA}/delivery-quote?method=pickup&state=LAGOS`);
  ok('pickup free', qPickup.data?.quote?.deliverable===true && qPickup.data?.quote?.fee===0, JSON.stringify(qPickup.data));

  const qB = await req(`/api/store/${slugB}/delivery-quote?method=standard&state=LAGOS`);
  ok('store B still flat legacy (isolation)', qB.data?.quote?.source==='flat' && qB.data?.quote?.fee===1500, JSON.stringify(qB.data));

  console.log('\n5. Checkout server recomputes quote / ignores tampered fee');
  // add item to A cart
  const addA = await req(`/api/store/${slugA}/cart`,'POST',{ productId: pA.data.id, quantity: 1 });
  const cartA = cartCookie(addA.setCookie);
  ok('cart A created', addA.status===201 && !!cartA, addA.text);
  const badCheckout = await req(`/api/store/${slugA}/checkout`,'POST',{
    name:'Ada Test', email:'ada@test.com', deliveryMethod:'standard', deliveryStateCode:'FCT',
    deliveryAddress:{ state:'Federal Capital Territory', city:'Abuja', address:'1 Test St' },
    paymentMethod:'bank_transfer', deliveryFee:1, total:1
  }, { cookie: cartA });
  ok('undeliverable/tampered state rejected', badCheckout.status===400 || badCheckout.status===422, `${badCheckout.status} ${badCheckout.text}`);

  // valid checkout Lagos
  const okCheckout = await req(`/api/store/${slugA}/checkout`,'POST',{
    name:'Ada Test', email:'ada@test.com', deliveryMethod:'standard', deliveryStateCode:'LAGOS',
    deliveryAddress:{ state:'Lagos', city:'Ikeja', address:'1 Allen Ave' },
    paymentMethod:'bank_transfer', deliveryFee:1, total:1
  }, { cookie: cartA });
  ok('valid checkout succeeds', okCheckout.status===201, `${okCheckout.status} ${okCheckout.text}`);
  const orderA = await prisma.order.findUnique({ where: { id: okCheckout.data.orderId } });
  ok('server stored computed fee 2500 (ignored client 1)', Number(orderA?.deliveryFee)===2500, `fee=${orderA?.deliveryFee}`);
  ok('server stored total 7500', Number(orderA?.total)===7500, `total=${orderA?.total}`);
  ok('order stores state code', orderA?.deliveryStateCode==='LAGOS', orderA?.deliveryStateCode);
  ok('order stores quote json', !!orderA?.deliveryQuoteJson && orderA.deliveryQuoteJson.fee===2500, JSON.stringify(orderA?.deliveryQuoteJson));

  console.log('\n6. Legacy store checkout unchanged');
  const addB = await req(`/api/store/${slugB}/cart`,'POST',{ productId: pB.data.id, quantity: 1 });
  const cartB = cartCookie(addB.setCookie);
  const checkoutB = await req(`/api/store/${slugB}/checkout`,'POST',{
    name:'Bola Test', email:'bola@test.com', deliveryMethod:'standard',
    deliveryAddress:{ state:'Lagos', city:'Ikeja', address:'2 Road' }, paymentMethod:'bank_transfer'
  }, { cookie: cartB });
  ok('legacy store checkout works', checkoutB.status===201, `${checkoutB.status} ${checkoutB.text}`);
  const orderB = await prisma.order.findUnique({ where: { id: checkoutB.data.orderId } });
  ok('legacy store keeps flat fee 1500', Number(orderB?.deliveryFee)===1500, `fee=${orderB?.deliveryFee}`);
  ok('legacy store total 8500', Number(orderB?.total)===8500, `total=${orderB?.total}`);

  console.log('\n7. Cross-tenant settings isolation');
  const getB = await req('/api/settings/delivery-rates','GET',undefined,authB);
  ok('store B sees own flat mode', getB.status===200 && getB.data?.mode==='flat' && (getB.data?.zones||[]).length===0, JSON.stringify(getB.data));

  console.log(`\n${failed ? 'FAILED' : 'ALL PASSED'}`);
  process.exit(failed ? 1 : 0);
}

main().catch((e)=>{ console.error('Fatal:', e); process.exit(1); }).finally(async ()=>{ await prisma.$disconnect(); });
