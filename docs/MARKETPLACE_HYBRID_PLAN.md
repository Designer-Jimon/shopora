# SHOPORA Hybrid Marketplace Plan (Plan Only)

Status: PROPOSAL - no implementation in this pass.
Scope: keep isolated per-merchant stores at `/<slug>` and add a public marketplace layer at `/`.
Constraint: original SHOPORA design/copy only (no Jumia brand/colors/wording). ASCII punctuation only.

## 1. Inspection summary (current architecture)

- Tenancy/data: `Business` is the tenant. Tenant-scoped rows carry `businessId` (`Product`, `Category`, `Order`, `Cart`, `StoreDiscount`, `StorePromotion`, `Transaction`, inventory, etc.). Storefront reads resolve tenant by `Business.slug` (`src/lib/storefront.ts#getStorefrontBusiness`) and only expose `isActive` business + `status='active'` products.
- Identity (hard rules): `User.email` unique, `User.phone` unique. `BusinessStaff.userId` is `@@unique([userId])` => one business per user, enforced in DB and staff-invite flow. Session resolver (`src/lib/auth/session.ts`) gives platform-admin priority over business; business session requires active `BusinessStaff` for the JWT businessId. Dashboard guard (`src/lib/dashboard.ts`) enforces business_user + completed onboarding.
- Customers today: no `Customer` model. Buyers are `User` rows (role customer, no BusinessStaff) or guests. `Order` stores customerName/email/phone snapshot and optional `userId`. Guest checkout is supported.
- Cart: per-business, per-session. `Cart @@unique([businessId, sessionId])`, cookie `shopora_cart_session` (httpOnly, 30d). APIs: `/api/store/[slug]/cart` (+ item). `addToCart`/queries always scope by resolved businessId.
- Checkout/payments: one order per business. `placeOrder` takes one `businessId` + one cart session, validates stock, decrements in transaction, creates Order/Items/History, clears cart. Payment is per-merchant Paystack connection (`getConnectedProvider(businessId)`); checkout starts Paystack for that business only. "One shop per checkout" already matches.
- Delivery: `Business.deliveryConfig` JSON with flat-fee methods (`getDeliveryMethods` in `src/lib/order.ts`, default pickup/standard/express). Checkout validates address for non-pickup but does not price by state.
- Catalog: business-scoped `Category` (unique per business+slug). `Product` has price/discountPrice/stock/status/variants/images/seo fields; no global category, no structured specs JSON, no rating aggregates.
- Root/routes: `/` is marketing landing (`src/app/page.tsx`). Storefront is `src/app/(storefront)/[slug]/...` so `/<slug>` is a dynamic single-segment route; static app routes win over it. No reserved-slug list found.
- Caching/limits: React `cache()` for per-request dedupe (`getStorefrontBusiness`, `getCartCount`). In-process subscription state TTL cache (`SUBSCRIPTION_STATE_TTL_MS`, 30s) in `src/lib/subscriptions/state.ts`. No `unstable_cache`/ISR tags. In-process fixed-window rate limit (`src/lib/rate-limit.ts`, single-instance only). Neon latency constraint => home/marketplace queries must be few, consolidated, indexed, and cached.
- Security boundaries: `withTenant`/`requireAuthHandler` resolve session (optional/required), enforce subscription write gate and impersonation-sensitive guards. Storefront public routes resolve business by slug and filter active/published data. No cross-tenant public read module exists today.

## 2. Conflicts / risks vs current identity and architecture (must decide)

1. "Buyer accounts separate from seller accounts" conflicts with identity invariants.
   - Current: one global `User` per email/phone; `BusinessStaff.userId` UNIQUE means a user can belong to at most one business and cannot also be "just another role" on another business. There is no buyer profile table.
   - Impact: the same email cannot be a seller and a buyer. A seller cannot follow/review/receive buyer notifications under the same account.
   - Recommended (keeps invariants, lowest risk): keep separate accounts by email (literal separation). Add a `BuyerProfile` (1:1 optional with a `User` that has no BusinessStaff/platform-admin role) for marketplace buyer features. Enforce in auth: buyer signup/signin uses buyer flow; seller accounts cannot use buyer-only endpoints. Do NOT weaken `BusinessStaff.userId` uniqueness.
   - Alternative (higher risk, not recommended now): allow account linking/profiles under one login; requires reworking session/role model and tenant isolation assumptions.
2. Root `/` changes meaning (landing -> marketplace). Existing marketing links/SEO expect landing. Decision needed: move landing to `/sell` (or `/for-business`) and make `/` marketplace home; add redirects.
3. Slug collision: `/<slug>` catches any single-segment path. Marketplace needs routes like `/search`, `/cart`, `/categories`, `/deals`, `/account`, `/orders`, `/sell`, `/help`, `/about`, `/policies`. A merchant could register these slugs today (no reserved list). Must add reserved-slug blocklist + enforce in slug create/update APIs; keep static routes at app root so they win.
4. Cart grouping "by shop" vs current single-business cart cookie.
   - Current cookie is global (`shopora_cart_session`) but cart rows are per business; this is compatible (same sessionId can have multiple Cart rows across businesses). Missing piece: marketplace aggregation read and a cart UX that checks out one shop at a time.
   - Conflict to avoid: do NOT create a single cross-business order/checkout.
5. Per-state delivery pricing conflicts with current `deliveryConfig` JSON flat fees. Needs a backward-compatible shape (versioned config) so existing stores keep working; checkout and product delivery panel must read the same resolver.
6. Guest checkout vs "verified purchase only" reviews/follows notifications.
   - Guests have no account; reviews require account. Verified purchase can be linked by normalized email + paid/delivered order item, but account creation must prove email ownership before linking reviews/notifications. Add verified-email requirement for review posting/linking.
7. "Notify followers ... in-app" requires new notification storage/delivery; none exists. Must be batched (outbox/cron) to avoid write amplification on stock/price changes.
8. View/ranking signals are abuse-prone and add write load on Neon. Do not write on every page render synchronously; use sampled, deduped, rate-limited event ingestion.
9. Cross-tenant public reads are a new trust boundary. Current storefront module is safely tenant-scoped by slug; marketplace module must never expose private fields (secrets, staff, emails, internal notes, payment provider secrets, draft products, inactive/cancelled stores where policy requires).

## 3. Phased roadmap (delivery pricing per state first)

### Phase 0 - Foundations (prereq, no user-visible marketplace yet)
- Add reserved slug registry (code constant + DB-safe validation) and enforce in business slug set/update.
- Introduce route namespace decision (`/` marketplace later, `/sell` landing, static marketplace routes).
- Add `src/lib/marketplace/` public-read module conventions and DTO types.
- Add feature flag/setting (`marketplace_enabled`) in `PlatformSetting`.
- Add observability/audit events for moderation-sensitive actions.
- Exit: existing storefront `/<slug>` unaffected; slug reservation enforced; tests pass.

### Phase 1 - Delivery pricing per state (FIRST delivery feature)
- Extend delivery config to support per-state rates per delivery method (backward compatible with flat fee).
- Merchant dashboard UI: configure states/rates (and fallback) per method.
- Storefront + marketplace product page delivery panel: choose state, see fee/ETA from merchant config.
- Checkout uses resolved state rate; order snapshot stores resolved delivery quote.
- Public read exposes only delivery quote inputs/results needed.
- Exit: existing flat-fee stores behave unchanged; per-state stores quote correctly; checkout totals match quote.

### Phase 2 - Global taxonomy and merchant mapping
- Super-admin managed global category tree (marketplace taxonomy).
- Merchant maps each product to one primary global category.
- Keep per-store categories for store navigation.
- Backfill/migration tool: admin can map uncategorized products.
- Exit: taxonomy CRUD audited; product mapping validated tenant-safely.

### Phase 3 - Marketplace home and discovery (public)
- New marketplace home at `/` with original SHOPORA design: top bar (logo, search, account, help, cart), global category bar with hover menus, flash sales (countdown), recently viewed (client-side local storage), top selling, newest, full footer (help/about/sell-on-SHOPORA/policies/newsletter consent).
- Search results and category browse pages.
- Public-read module + cached queries.
- Seller landing moved to `/sell`.
- Exit: home loads within budget on Neon; no private data leak; slug collisions handled.

### Phase 4 - Marketplace product detail
- Product page: gallery, price, discount, stock, delivery panel (state -> fee), seller card (shop rating, performance, follow), more from seller, related products, tabs (details/specifications/verified customer feedback + rating breakdown).
- Add structured specifications and rich description in merchant product create/edit.
- Exit: only active products from active/non-cancelled stores shown; delivery quote uses Phase 1.

### Phase 5 - Buyer accounts, cart grouping, one-shop checkout
- Buyer account (separate) registration/login/profile; guest checkout remains.
- Marketplace cart groups items by shop (aggregation of per-business carts by session/user).
- Checkout CTA per shop; handoff to existing per-store checkout (one shop per checkout).
- Account needed for follow/review/notifications.
- Exit: no cross-business order; cart aggregation tenant-safe.

### Phase 6 - Ratings, reviews, moderation
- Verified-purchase product/shop reviews, one per order-item (product) and one per order (shop).
- Rating breakdown and aggregates.
- Report review/shop abuse; super-admin moderation queue/actions.
- Exit: only eligible verified buyers can review; moderation audited.

### Phase 7 - Follow shops and in-app notifications
- Follow/unfollow shop (buyer account required).
- Notification inbox (in-app) for back-in-stock, new product, price drop.
- Event outbox + batch processor to dedupe/spam-limit.
- Exit: notifications are batched, deduped, tenant-safe.

### Phase 8 - Shop ranking and view tracking
- Unique viewer counting (privacy-safe), sales/rating/performance signals.
- Ranking score materialized for home "top shops/top selling".
- Anti-abuse/rate limits.
- Exit: ranking reproducible, abuse controls active, no synchronous write on public render.

## 4. Prisma models by phase (tenant-safe, indexed)

Notes: additive models. Tenant-owned rows keep `businessId` and indexes. Public-marketplace rows referencing tenant data carry `businessId` where useful. Use Decimal for money, DateTime for windows.

### Phase 1 - Delivery pricing per state

```prisma
// Additive, backward compatible. Keep Business.deliveryConfig for legacy/fallback.
model DeliveryZone {
  id          String   @id @default(cuid())
  businessId  String
  name        String   // e.g. "Lagos"
  stateCode   String   // normalized code, e.g. "LAGOS"
  countryCode String   @default("NG")
  isActive    Boolean  @default(true)
  createdAt   DateTime @default(now())
  updatedAt   DateTime @updatedAt

  business Business       @relation(fields: [businessId], references: [id], onDelete: Cascade)
  rates    DeliveryRate[]

  @@unique([businessId, stateCode])
  @@index([businessId, isActive])
  @@index([stateCode])
}

model DeliveryRate {
  id         String   @id @default(cuid())
  businessId String   // denormalized for tenant-safe queries
  zoneId     String
  methodId   String   // matches delivery method key (pickup/standard/express/custom)
  methodName String
  fee        Decimal  @db.Decimal(12, 2)
  minDays    Int?
  maxDays    Int?
  isActive   Boolean  @default(true)
  createdAt  DateTime @default(now())
  updatedAt  DateTime @updatedAt

  business Business     @relation(fields: [businessId], references: [id], onDelete: Cascade)
  zone     DeliveryZone @relation(fields: [zoneId], references: [id], onDelete: Cascade)

  @@unique([zoneId, methodId])
  @@index([businessId, methodId])
  @@index([businessId, isActive])
}

// Order additions (additive)
deliveryStateCode String?
deliveryQuoteJson Json? // {stateCode, methodId, methodName, fee, minDays, maxDays, source}
@@index([businessId, deliveryStateCode])
```

Migration rule: if no DeliveryZone/Rate exists, resolver falls back to existing `deliveryConfig` flat method fee.

### Phase 2 - Global taxonomy and mapping

```prisma
model MarketplaceCategory {
  id          String   @id @default(cuid())
  name        String
  slug        String   @unique
  description String?
  parentId    String?
  iconKey     String?
  sortOrder   Int      @default(0)
  isActive    Boolean  @default(true)
  createdAt   DateTime @default(now())
  updatedAt   DateTime @updatedAt

  parent   MarketplaceCategory?  @relation("MarketplaceCategoryChildren", fields: [parentId], references: [id], onDelete: SetNull)
  children MarketplaceCategory[] @relation("MarketplaceCategoryChildren")
  products Product[]

  @@index([parentId, sortOrder])
  @@index([isActive, sortOrder])
}

// Product additions
marketplaceCategoryId String?
marketplaceCategory   MarketplaceCategory? @relation(fields: [marketplaceCategoryId], references: [id], onDelete: SetNull)
@@index([marketplaceCategoryId, status])
@@index([businessId, marketplaceCategoryId])
```

Super-admin CRUD only (`requirePlatformPermission`), audited via `AuditLog`.

### Phase 3 - Marketplace discovery/support

```prisma
model MarketplaceSearchEvent {
  id          String   @id @default(cuid())
  sessionId   String?
  buyerUserId String?
  query       String
  normalizedQ String
  resultCount Int
  createdAt   DateTime @default(now())

  @@index([createdAt])
  @@index([normalizedQ, createdAt])
}

// Optional materialized snapshot for home (recommended for Neon)
model MarketplaceHomeSnapshot {
  id          String   @id @default(cuid())
  key         String   @unique // e.g. "home_v1"
  payloadJson Json
  generatedAt DateTime @default(now())
  expiresAt   DateTime

  @@index([expiresAt])
}
```

Snapshot payload contains public DTOs only.

### Phase 4 - Product details/specifications

```prisma
// Product additions
descriptionRich     String? // sanitized rich text/markdown output
specificationsJson  Json?   // [{group:"General", items:[{key:"Brand", value:"..."}]}]
marketplaceListedAt DateTime?

@@index([status, marketplaceListedAt])
```

Validation: strict schema (max groups/items/key/value lengths, plain text values), sanitize rich description server-side.

### Phase 5 - Buyer accounts and marketplace cart

```prisma
model BuyerProfile {
  id          String   @id @default(cuid())
  userId      String   @unique
  displayName String?
  phone       String?
  stateCode   String?
  createdAt   DateTime @default(now())
  updatedAt   DateTime @updatedAt

  user          User                @relation(fields: [userId], references: [id], onDelete: Cascade)
  follows       ShopFollow[]
  reviews       ProductReview[]
  shopReviews   ShopReview[]
  notifications BuyerNotification[]

  @@index([stateCode])
}
```

Identity rule (recommended): BuyerProfile may exist only for users with no `BusinessStaff` row and no active platform-admin buyer misuse; enforce in service layer.

Cart: reuse existing `Cart`/`CartItem` (already per business + session). Add optional buyer ownership:

```prisma
// Cart additions
buyerUserId String?
@@index([buyerUserId, updatedAt])
```

Marketplace cart is an aggregated read over carts with same `sessionId` (guest) or `buyerUserId` (logged in), grouped by business; no cross-business cart row.

### Phase 6 - Ratings and reviews

```prisma
model ProductReview {
  id          String   @id @default(cuid())
  businessId  String
  productId   String
  orderId     String
  orderItemId String
  buyerUserId String
  rating      Int
  title       String?
  body        String?
  status      String   @default("published") // pending|published|hidden|removed
  isVerified  Boolean  @default(true)
  createdAt   DateTime @default(now())
  updatedAt   DateTime @updatedAt

  business  Business     @relation(fields: [businessId], references: [id], onDelete: Cascade)
  product   Product      @relation(fields: [productId], references: [id], onDelete: Cascade)
  order     Order        @relation(fields: [orderId], references: [id], onDelete: Cascade)
  orderItem OrderItem    @relation(fields: [orderItemId], references: [id], onDelete: Cascade)
  buyer     BuyerProfile @relation(fields: [buyerUserId], references: [userId], onDelete: Cascade)
  reports   ReviewReport[]

  @@unique([orderItemId, buyerUserId])
  @@index([productId, status, createdAt])
  @@index([businessId, status, createdAt])
  @@index([buyerUserId, createdAt])
}

model ShopReview {
  id          String   @id @default(cuid())
  businessId  String
  orderId     String
  buyerUserId String
  rating      Int
  body        String?
  status      String   @default("published")
  isVerified  Boolean  @default(true)
  createdAt   DateTime @default(now())
  updatedAt   DateTime @updatedAt

  business Business     @relation(fields: [businessId], references: [id], onDelete: Cascade)
  order    Order        @relation(fields: [orderId], references: [id], onDelete: Cascade)
  buyer    BuyerProfile @relation(fields: [buyerUserId], references: [userId], onDelete: Cascade)
  reports  ReviewReport[]

  @@unique([orderId, buyerUserId])
  @@index([businessId, status, createdAt])
  @@index([buyerUserId, createdAt])
}

model ReviewReport {
  id              String   @id @default(cuid())
  businessId      String
  productReviewId String?
  shopReviewId    String?
  reporterUserId  String?
  reason          String
  details         String?
  status          String   @default("open") // open|investigating|actioned|dismissed
  createdAt       DateTime @default(now())
  resolvedAt      DateTime?
  resolvedById    String?

  business      Business       @relation(fields: [businessId], references: [id], onDelete: Cascade)
  productReview ProductReview? @relation(fields: [productReviewId], references: [id], onDelete: Cascade)
  shopReview    ShopReview?    @relation(fields: [shopReviewId], references: [id], onDelete: Cascade)

  @@index([status, createdAt])
  @@index([businessId, status])
}

// Product/Business aggregate additions
// Product:  ratingAvg Decimal? @db.Decimal(3,2), ratingCount Int @default(0)
// Business: shopRatingAvg Decimal? @db.Decimal(3,2), shopRatingCount Int @default(0)
```

### Phase 7 - Follows and notifications

```prisma
model ShopFollow {
  id          String   @id @default(cuid())
  businessId  String
  buyerUserId String
  createdAt   DateTime @default(now())

  business Business     @relation(fields: [businessId], references: [id], onDelete: Cascade)
  buyer    BuyerProfile @relation(fields: [buyerUserId], references: [userId], onDelete: Cascade)

  @@unique([businessId, buyerUserId])
  @@index([buyerUserId, createdAt])
  @@index([businessId, createdAt])
}

model BuyerNotification {
  id          String   @id @default(cuid())
  buyerUserId String
  businessId  String?
  productId   String?
  type        String   // back_in_stock|new_product|price_drop|order_update|system
  title       String
  body        String
  href        String?
  dedupeKey   String?
  isRead      Boolean  @default(false)
  createdAt   DateTime @default(now())
  readAt      DateTime?

  buyer    BuyerProfile @relation(fields: [buyerUserId], references: [userId], onDelete: Cascade)
  business Business?    @relation(fields: [businessId], references: [id], onDelete: SetNull)
  product  Product?     @relation(fields: [productId], references: [id], onDelete: SetNull)

  @@unique([buyerUserId, dedupeKey])
  @@index([buyerUserId, isRead, createdAt])
  @@index([businessId, createdAt])
}

model NotificationOutbox {
  id          String   @id @default(cuid())
  businessId  String
  productId   String?
  eventType   String   // stock_back|new_product|price_drop
  payloadJson Json
  status      String   @default("pending") // pending|processing|sent|failed
  dedupeKey   String   @unique
  runAfter    DateTime @default(now())
  createdAt   DateTime @default(now())
  processedAt DateTime?

  @@index([status, runAfter])
  @@index([businessId, createdAt])
}
```

Batching: product/stock/price changes enqueue outbox rows (dedupeKey includes business+product+event+time window). Cron job fans out to followers in batches and creates `BuyerNotification` rows.

### Phase 8 - Ranking and view tracking

```prisma
model ShopMetricDaily {
  id           String   @id @default(cuid())
  businessId   String
  day          DateTime
  uniqueViews  Int      @default(0)
  productViews Int      @default(0)
  ordersCount  Int      @default(0)
  revenue      Decimal  @default(0) @db.Decimal(12, 2)
  avgRating    Decimal? @db.Decimal(3, 2)
  ratingCount  Int      @default(0)
  score        Decimal  @default(0) @db.Decimal(8, 4)

  business Business @relation(fields: [businessId], references: [id], onDelete: Cascade)

  @@unique([businessId, day])
  @@index([day, score])
  @@index([businessId, day])
}

model ProductViewEvent {
  id         String   @id @default(cuid())
  businessId String
  productId  String
  viewerHash String   // hash(sessionId/ip/ua bucket), not raw PII
  day        DateTime
  createdAt  DateTime @default(now())

  business Business @relation(fields: [businessId], references: [id], onDelete: Cascade)
  product  Product  @relation(fields: [productId], references: [id], onDelete: Cascade)

  @@unique([productId, viewerHash, day])
  @@index([businessId, day])
  @@index([productId, day])
}
```

Ranking score (computed in batch job, not request path): weighted normalized uniqueViews + sales + ratingCount/avg + recency penalty. Exclude suspended/cancelled/inactive stores.

## 5. Public-read module design (cross-tenant, public fields only)

Create server-only modules under `src/lib/marketplace/`:

- `types.ts` - public DTOs only (no Prisma model leaks).
- `public-catalog.ts` - list/search products across businesses.
- `public-shops.ts` - shop card/profile public data.
- `public-taxonomy.ts` - global categories.
- `delivery-quote.ts` - state fee quote.
- `home.ts` - home sections composition.
- `cache.ts` - cache tags/TTL helpers.

Rules:
- Public DTO whitelist example (product card): `id, name, slug, price, effectivePrice, discountPercent, imageUrl, inStock, business:{id,name,slug,logoUrl,ratingAvg,ratingCount}, marketplaceCategory:{id,name,slug}`. Never include: `paymentProviderSecret`, owner/staff emails, internal notes, draft/archived status, cost/margin, raw deliveryConfig, buyer PII.
- Every query hard-filters: `product.status='active'`, `business.isActive=true`, subscription not cancelled (or explicit marketplace eligibility rule), marketplace listing enabled when introduced.
- Tenant safety: no `where` from client except validated IDs/slugs; never accept `businessId` from public request to read private data.
- Read path uses `prisma` directly (read-only) with `select` DTO projections; no `getTenantContext().businessId` dependency.
- For store-specific public reads continue using existing `storefront.ts`; marketplace module is for cross-store reads only.

Suggested DTO contract:

```ts
export type PublicProductCard = {
  id: string; slug: string; name: string;
  price: number; discountPrice: number | null; effectivePrice: number;
  imageUrl: string | null; inStock: boolean;
  shop: { slug: string; name: string; logoUrl: string | null; ratingAvg: number | null; ratingCount: number };
  category: { slug: string; name: string } | null;
};
```

## 6. Caching strategy (Neon latency aware)

- Goal: marketplace home <= few DB round trips on cache hit; no per-card N+1.
- Use `unstable_cache` (Next) for public read functions with tags and TTLs.
  - `marketplace:taxonomy` TTL 10m, tag `marketplace-taxonomy`.
  - `marketplace:home:newest` TTL 60s, tag `marketplace-products`.
  - `marketplace:home:top-selling` TTL 120s, tag `marketplace-ranking`.
  - `marketplace:home:flash` TTL 60s, tag `marketplace-deals`.
  - `marketplace:shop:{slug}` TTL 60s, tag `shop:{businessId}`.
  - `marketplace:product:{id}` TTL 60s, tag `product:{id}`.
- Revalidate via `revalidateTag` in mutations/admin actions (product change, discount change, order paid, review moderated, taxonomy change).
- Keep React `cache()` for per-request dedupe inside one render.
- Avoid DB writes in render/layout. Move view tracking to POST `/api/marketplace/events/view` with rate limit + dedupe and async/batched aggregation.
- Use consolidated Prisma queries (`select`, `take`, ordered indexes). Home sections fetched in parallel server-side (`Promise.all`) behind cache.
- For Neon cold starts/latency: prefer one snapshot read (`MarketplaceHomeSnapshot`) regenerated on schedule (1-2 min) for anonymous home page; fall back to live cached queries.
- In-process rate limiter is single-instance only; keep for abuse throttling but document limitation. If scaled, move to shared Redis limiter.

## 7. Route map and slug-collision handling

### Public routes (marketplace)
- `/` - marketplace home (Phase 3; replaces landing).
- `/search?q=` - global search.
- `/categories` and `/categories/[categorySlug]` - global taxonomy browse.
- `/deals` - flash sales/time-limited discounts.
- `/products/[productId]` - marketplace product detail (canonical global; product slug not globally unique).
- `/shops/[shopSlug]` - public shop profile/collection (optional alias to `/<slug>`).
- `/cart` - marketplace cart grouped by shop.
- `/checkout` - redirect/helper only (explains one-shop checkout) or deep-link to shop checkout.
- `/account` - buyer account area (auth required).
- `/account/orders`, `/account/reviews`, `/account/follows`, `/account/notifications`.
- `/sell` - business landing (moved from `/`).
- `/help`, `/about`, `/policies/*` - footer pages.

### Existing routes kept
- `/<slug>` and `/<slug>/products/*`, cart, checkout, orders - isolated store storefront (unchanged).
- `/dashboard/*`, `/api/*`, `/admin/*`, `/login`, `/register`, `/setup`, `/forgot-password`, `/reset-password`.

### Slug collision rules
- Static root routes take precedence in Next.js; still reserve them as business slugs.
- Reserved slugs (minimum): `api, admin, dashboard, login, register, setup, forgot-password, reset-password, sell, shop, shops, cart, checkout, account, orders, search, categories, category, deals, products, product, p, help, about, policies, terms, privacy, contact, notifications, marketplace, _next, static, favicon.ico`.
- Enforce in: slug validation helper, business create/update API, admin tools, and seed/migration audit script.
- DB migration: detect existing businesses using reserved slugs; fail migration with report (manual rename) rather than auto-renaming live stores.
- Marketplace product URLs use productId (cuid) not global slug; store URLs keep business slug + product slug.

## 8. Security and abuse risks

- Cross-tenant data leak: public marketplace queries must use explicit `select` DTOs and fixed filters (`active`, non-cancelled, public). Never expose order/customer/payment/secret/staff fields.
- Fake reviews: require logged-in BuyerProfile + verified purchase (paid/delivered order item owned by buyer identity) + one review per order item + rate limit + moderation/reporting. Block review if order refunded/cancelled (policy).
- View inflation/ranking fraud: do not trust raw client counters. Use server-side event endpoint, per-session/IP hash dedupe (`productId+viewerHash+day` unique), rate limit, bot filtering, ignore self-views from business staff sessions, and batch aggregation.
- Scraping: rate-limit search/list endpoints, cap page size, require pagination limits, bot detection/challenge on spikes, no internal IDs beyond public-safe IDs already used, cache anonymous responses.
- Account abuse: separate buyer/seller accounts means attackers can create buyer accounts; require email verification before review/follow/notification actions, throttle signup/login/reset/review/report endpoints.
- Review/report spam: per-user/day limits, min account age or verified purchase requirement, profanity/URL filters, moderation queue.
- Notification spam: dedupe keys + time window batching (e.g. one back-in-stock notification per product/buyer/24h), user notification preferences.
- Delivery quote tampering: compute fee server-side from merchant config; checkout re-resolves quote and stores snapshot; do not trust client fee.
- Impersonation/admin actions: moderation and taxonomy changes require platform permissions and audit logs.
- PII: viewerHash must be salted hash; do not store raw IP in analytics rows. Follow data minimization.

## 9. Super-admin moderation tools needed

- Marketplace taxonomy manager (create/edit/reorder/disable categories).
- Product listing moderation: hide/unlist product from marketplace, reason, audit.
- Shop moderation: feature/unfeature, hide from marketplace, suspend (existing) with marketplace effect.
- Review moderation queue: filter by status/report count/business/product/date; actions approve/hide/remove/restore; record reason.
- Report inbox for product/shop reviews: assign, resolve, dismiss, actioned.
- Buyer account moderation: disable abusive buyer profile/review privileges (not seller account).
- Notification/outbox monitor: failed jobs, dedupe stats, manual retry.
- Ranking controls: recompute snapshot, exclude shop/product from ranking, inspect score components.
- Delivery config audit viewer (read-only) for dispute support.

All actions write `AuditLog` with actor, target, reason, metadata.

## 10. Test plan per phase (includes tenant isolation)

### Phase 0
- Unit: reserved-slug validator rejects marketplace/static slugs case-insensitively.
- API: business slug create/update returns conflict for reserved slugs.
- Regression: existing store slugs still resolve; no route shadowing for `/dashboard`, `/login`, etc.
- Isolation: no tenant data touched.

### Phase 1 (delivery pricing per state)
- Unit: delivery quote resolver (flat fallback, per-state rate, inactive zone/rate, unknown state, pickup).
- API: merchant can CRUD own zones/rates only; other tenant gets 404/forbidden.
- Checkout: totals use server-resolved state fee; tampered client fee ignored.
- Storefront: product page shows selected state fee for that business only.
- Isolation: business A rates never appear for business B; order snapshot contains A's quote only.
- Regression: existing stores with only `deliveryConfig` still checkout.

### Phase 2 (global taxonomy)
- Unit: category tree validation (slug unique, parent exists, no cycle).
- Admin API: only platform admin can manage taxonomy.
- Merchant API: product mapping accepts only existing active global category; product must belong to merchant.
- Isolation: merchant cannot map another tenant's product.
- Public: inactive categories not shown.

### Phase 3 (marketplace home/discovery)
- Integration: home/search/category pages return only active products from active, non-cancelled eligible businesses.
- Data leak test: DTOs contain no email/phone/secret/internal fields.
- Caching: same query hits cache; mutation revalidates tag.
- Perf: assert query count/budget for home sections (no N+1).
- Slug collision: `/sell`, `/search`, `/cart` resolve to marketplace pages, not storefront tenant lookup.
- Isolation: product from business B never appears under business A store context; cross-tenant list only through public DTO module.

### Phase 4 (product detail/specs)
- Unit: specs schema validator/sanitizer; rich description sanitizer.
- UI/API: merchant can save specs for own product only.
- Public: marketplace product page shows seller card/more-from-seller scoped correctly.
- Delivery panel: state quote matches merchant config and updates total display only.
- Isolation: "more from seller" contains only same business active products.

### Phase 5 (buyer accounts/cart/checkout)
- Auth: buyer signup/login separate; seller account cannot access buyer-only mutation endpoints.
- Cart aggregation: session with carts in business A and B returns two groups; totals independent.
- Checkout: starting checkout from group A creates order only for A and clears only A cart.
- Guest: guest can checkout; cannot follow/review/see notifications.
- Isolation: buyer cannot read another buyer cart/orders/notifications; cart item IDs cannot be mutated across business carts.

### Phase 6 (ratings/reviews)
- Unit: verified-purchase eligibility (paid/delivered, matching order item, buyer identity).
- API: cannot review without account; cannot review unpurchased product; duplicate review blocked.
- Moderation: super admin can hide/remove; audit log written.
- Public: hidden/removed reviews not shown; aggregates recomputed correctly.
- Abuse: rate limit review/report endpoints.
- Isolation: review row binds businessId/productId/orderItemId; cannot attach review to another tenant's order item.

### Phase 7 (follows/notifications)
- Unit: follow uniqueness; dedupe key generation; batching window.
- Integration: stock/price/new product events create outbox rows; processor creates one notification per follower per dedupe window.
- API: follow requires buyer account; unfollow idempotent.
- Isolation: notifications only for follower's BuyerProfile; no cross-buyer leakage.
- Spam: repeated stock toggles do not fan out unbounded notifications.

### Phase 8 (ranking/views)
- Unit: viewerHash dedupe same day; score calculation.
- API: view event rate limited; invalid product/business rejected.
- Job: daily aggregation computes uniqueViews/orders/rating/score; inactive/cancelled excluded.
- Abuse: repeated views from same viewerHash/day counted once.
- Isolation: metrics rows scoped by businessId; public ranking exposes only public shop fields.

## 11. Rollout / safety notes

- Feature-flag marketplace surfaces until Phase 5/6 are stable.
- Backward-compat migrations first (additive columns/tables), then backfill, then enforce.
- Keep `/<slug>` storefront as source of truth for merchant-owned shopping flow.
- Do not run cross-tenant writes from public requests except controlled, rate-limited event ingestion.
- Reuse existing order/payment/tenant/audit primitives; do not bypass `withTenant`/permission guards for admin/merchant mutations.

## 12. Open decisions for approval

1. Buyer/seller account policy under unique-email rule: separate emails (recommended) vs linked profiles.
2. Landing page relocation (`/sell` recommended) and SEO redirects.
3. Product detail canonical URL: `/products/[productId]` (recommended) vs slug-based global route.
4. Review eligibility: delivered-only or paid+delivered; one review per order item vs per product lifetime.
5. "Performance" score definition for seller card (delivery speed, cancel rate, response proxies) - needs measurable inputs.
6. Whether cancelled/suspended stores appear in marketplace search (recommended: no).
7. Email verification requirement before posting reviews/follows/notifications.

## 13. Recommended implementation order summary

1. Phase 0 foundations (slug reservation, route plan, module skeleton, flags).
2. Phase 1 delivery pricing per state (merchant config + delivery panel + checkout quote).
3. Phase 2 global taxonomy + product mapping.
4. Phase 3 marketplace home/search/categories + cached public reads.
5. Phase 4 marketplace product detail + specs.
6. Phase 5 buyer accounts + grouped cart + one-shop checkout handoff.
7. Phase 6 verified reviews + moderation.
8. Phase 7 follows + batched in-app notifications.
9. Phase 8 ranking + unique-view tracking + anti-abuse.

Stop point: plan only. No schema, route, or runtime code implemented.

## 14. Approved decisions

Approved: Phase 0 and Phase 1 ONLY of this plan. Do not start Phase 2 or later. Do not change the landing page at `/`.

- Marketplace listing will be opt-in per shop and per product (later).
- Delivery mode per business: flat (legacy) or per-state. In per-state mode an unlisted or disabled state is NOT deliverable (clear message before payment) unless the merchant sets a default fee. States are a fixed list of 36 states plus FCT. Standard and express fees are set per state. Pickup stays free and optional.
- Phase 0 scope: reserved-slug registry (use the list in this plan) enforced in slug validation helper, business create/update APIs, onboarding slug availability check and admin tools. Case-insensitive. A report-only script listing existing businesses that use reserved slugs (never rename them). `src/lib/marketplace/` skeleton with types only, and a `marketplace_enabled` PlatformSetting (default off).
- Phase 1 scope: DeliveryZone and DeliveryRate models as in this plan, plus order fields `deliveryStateCode` and `deliveryQuoteJson`. Legacy `deliveryConfig` stores must behave unchanged. Merchant dashboard delivery rates screen under Store (route proposed in implementation), permission `settings.write`, audit logged, same impersonation guard as other settings routes. Checkout order: Contact, Method, Delivery details (skipped for pickup), Review. Fee appears when buyer chooses a state and updates order summary. Server recomputes quote at order creation from merchant rates and ignores any client-sent fee. Past orders keep their saved quote. Delivery estimate on storefront product page (choose a state, see fees) using same resolver, if time allows (report honestly if not done). Migration: `prisma migrate diff ... --script`, review SQL, then `migrate deploy`. Database is remote Neon (expect slowness). Tests: `scripts/verify-delivery.mjs` and `test:delivery` npm script covering quote resolver (flat fallback, per-state, undeliverable state, pickup), tampered client fee ignored, cross-tenant isolation of rates and quotes, legacy stores unchanged, and reserved slugs. Also run `test:checkout`, `test:storefront`, `test:dashboard` and `npx tsc --noEmit`.
- Rules: file tools only (no PowerShell here-strings, Set-Content or redirection), UTF-8 without BOM, ASCII punctuation. Do not commit. If the same error happens twice, stop and ask.
