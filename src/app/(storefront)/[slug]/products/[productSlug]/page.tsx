import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getStorefrontBusiness, getStorefrontProduct, listMoreFromShop, listRelatedStoreProducts } from '@/lib/storefront';
import { getActiveDiscountRules } from '@/lib/discounts';
import Gallery from '../../../_components/Gallery';
import BuyPanel from '../../../_components/BuyPanel';
import DeliveryEstimate from '../../../_components/DeliveryEstimate';
import ProductCard from '../../../_components/ProductCard';
import ProductDetailsTabs from '../../../_components/ProductDetailsTabs';

export const dynamic = 'force-dynamic';

export async function generateMetadata({
  params,
}: {
  params: { slug: string; productSlug: string };
}): Promise<Metadata> {
  const biz = await getStorefrontBusiness(params.slug);
  if (!biz) return { title: 'Store not found' };
  const product = await getStorefrontProduct(biz.id, params.productSlug);
  if (!product) return { title: 'Product not found' };
  return {
    title: product.seoTitle ?? product.name,
    description: product.seoDescription ?? product.description ?? undefined,
  };
}

export default async function StoreProductDetail({
  params,
}: {
  params: { slug: string; productSlug: string };
}) {
  const biz = await getStorefrontBusiness(params.slug);
  if (!biz) notFound();

  const product = await getStorefrontProduct(biz.id, params.productSlug);
  if (!product) notFound();

  const [rules, moreFromShop, relatedProducts] = await Promise.all([
    getActiveDiscountRules(biz.id),
    listMoreFromShop(biz.id, product.id, 8),
    listRelatedStoreProducts(biz.id, { id: product.id, categoryId: product.categoryId }, 8),
  ]);

  const hasFeedback = false;

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <nav className="text-xs text-[var(--sf-muted)]">
        <Link href={`/${biz.slug}`} className="hover:text-[var(--sf-primary)]">
          {biz.name}
        </Link>
        <span className="mx-1.5">/</span>
        <Link href={`/${biz.slug}/products`} className="hover:text-[var(--sf-primary)]">
          Products
        </Link>
        <span className="mx-1.5">/</span>
        <span className="font-medium" style={{ color: 'var(--sf-text)' }}>
          {product.name}
        </span>
      </nav>

      <div className="mt-5 grid gap-6 lg:grid-cols-2 xl:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_320px]">
        <div>
          <Gallery images={product.images} alt={product.name} />
        </div>

        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--sf-muted)]">
            {product.brand ?? biz.name}
          </p>
          <h1 className="mt-2 text-2xl font-black tracking-tight sm:text-3xl" style={{ color: 'var(--sf-text)' }}>
            {product.name}
          </h1>

          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm text-[var(--sf-muted)]">
            {product.brand && <span>Brand: <span className="font-medium text-[var(--sf-text)]">{product.brand}</span></span>}
            {product.model && <span>Model: <span className="font-medium text-[var(--sf-text)]">{product.model}</span></span>}
            {product.category && (
              <span>
                Category:
                <Link
                  href={`/${biz.slug}/products?category=${product.category.id}`}
                  className="ml-1 font-medium text-[var(--sf-primary)] hover:underline"
                >
                  {product.category.name}
                </Link>
              </span>
            )}
          </div>

          <div className="mt-6">
            <BuyPanel product={product} slug={biz.slug} rules={rules} />
          </div>

          <div className="mt-5 rounded-xl border p-4" style={{ borderColor: 'var(--sf-border)', background: 'var(--sf-bg)' }}>
            <h2 className="text-sm font-bold" style={{ color: 'var(--sf-text)' }}>Product highlights</h2>
            <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
              {product.warranty && <div><dt className="text-[var(--sf-muted)]">Warranty</dt><dd className="font-medium text-[var(--sf-text)]">{product.warranty}</dd></div>}
              {product.whatsInBox && <div><dt className="text-[var(--sf-muted)]">What is in the box</dt><dd className="font-medium text-[var(--sf-text)]">{product.whatsInBox}</dd></div>}
              {product.weight != null && <div><dt className="text-[var(--sf-muted)]">Weight</dt><dd className="font-medium text-[var(--sf-text)]">{product.weight} kg</dd></div>}
              {product.sku && <div><dt className="text-[var(--sf-muted)]">SKU</dt><dd className="font-medium text-[var(--sf-text)]">{product.sku}</dd></div>}
            </dl>
            {!product.warranty && !product.whatsInBox && product.weight == null && !product.sku && (
              <p className="mt-2 text-sm text-[var(--sf-muted)]">More product details are available in the tabs below.</p>
            )}
          </div>
        </div>

        <aside className="space-y-4">
          <div className="rounded-xl border p-4" style={{ borderColor: 'var(--sf-border)', background: 'var(--sf-bg)' }}>
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--sf-muted)]">Sold by</p>
            <div className="mt-3 flex items-center gap-3">
              {biz.logoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={biz.logoUrl} alt={biz.name} className="h-12 w-12 rounded-lg border object-cover" style={{ borderColor: 'var(--sf-border)' }} />
              ) : (
                <div className="flex h-12 w-12 items-center justify-center rounded-lg text-sm font-black" style={{ background: 'var(--sf-tint)', color: 'var(--sf-primary)' }}>
                  {biz.name.slice(0, 1).toUpperCase()}
                </div>
              )}
              <div className="min-w-0">
                <Link href={`/${biz.slug}`} className="block truncate text-sm font-bold hover:underline" style={{ color: 'var(--sf-text)' }}>
                  {biz.name}
                </Link>
                <p className="text-xs text-[var(--sf-muted)]">Visit shop for more products</p>
              </div>
            </div>
            <Link
              href={`/${biz.slug}/products`}
              className="mt-4 inline-flex w-full items-center justify-center rounded-md border px-4 py-2 text-sm font-semibold"
              style={{ borderColor: 'var(--sf-border)', color: 'var(--sf-primary)', background: 'var(--sf-tint)' }}
            >
              View shop products
            </Link>
          </div>

          <DeliveryEstimate slug={biz.slug} />
        </aside>
      </div>

      <ProductDetailsTabs
        descriptionRich={product.descriptionRich}
        description={product.description}
        keyFeatures={product.keyFeatures}
        specifications={product.specifications}
        hasFeedback={hasFeedback}
      />

      {moreFromShop.length > 0 && (
        <section className="mt-10">
          <div className="flex items-end justify-between gap-4">
            <div>
              <h2 className="text-lg font-black" style={{ color: 'var(--sf-text)' }}>More from this shop</h2>
              <p className="mt-1 text-sm text-[var(--sf-muted)]">Other products from {biz.name}.</p>
            </div>
            <Link href={`/${biz.slug}/products`} className="text-sm font-semibold hover:underline" style={{ color: 'var(--sf-primary)' }}>View all</Link>
          </div>
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {moreFromShop.map((p) => (
              <ProductCard key={p.id} product={p} basePath={`/${biz.slug}`} rules={rules} />
            ))}
          </div>
        </section>
      )}

      {relatedProducts.length > 0 && (
        <section className="mt-10">
          <div>
            <h2 className="text-lg font-black" style={{ color: 'var(--sf-text)' }}>Related products</h2>
            <p className="mt-1 text-sm text-[var(--sf-muted)]">Similar picks from the same store.</p>
          </div>
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {relatedProducts.map((p) => (
              <ProductCard key={p.id} product={p} basePath={`/${biz.slug}`} rules={rules} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}