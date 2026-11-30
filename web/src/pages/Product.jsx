import { Fragment, useEffect, useMemo, useState } from 'react';
import { Link, useRouter } from '../lib/router.jsx';
import { imageUrl, money } from '../lib/format.js';
import { useFetch, useStore, usePageMeta, rememberViewed, recentlyViewed } from '../store/StoreContext.jsx';
import { Breadcrumbs, Price, Qty, ProductGrid, ErrorState, Empty, Stars } from '../components/ui.jsx';
import { ChevronLeft, ChevronRight, HeartIcon, HeartFilled, TruckIcon, ShieldIcon } from '../components/Icons.jsx';
import { post } from '../lib/api.js';

const HIDDEN_ATTRS = new Set(['notes']);

function Gallery({ images, name }) {
  const [i, setI] = useState(0);
  const [zoom, setZoom] = useState(false);
  const [origin, setOrigin] = useState('50% 50%');
  useEffect(() => { setI(0); setZoom(false); }, [images]);
  if (!images.length) return <div className="gallery"><div /><div className="main"><img src="/brand/monogram.webp" alt="" /></div></div>;
  const cur = images[Math.min(i, images.length - 1)];
  const step = (d) => setI((x) => (x + d + images.length) % images.length);
  return (
    <div className="gallery">
      <div className="thumbs" role="tablist" aria-label="Product images">
        {images.map((im, n) => (
          <button key={im.id} type="button" role="tab" aria-current={n === i} aria-label={`Image ${n + 1}`} onClick={() => setI(n)}>
            <img src={imageUrl(im.key, 'sq300')} alt="" width="76" height="76" loading="lazy" />
          </button>
        ))}
      </div>
      <div
        className={`main${zoom ? ' zoomed' : ''}`}
        onClick={() => setZoom((z) => !z)}
        onMouseMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); setOrigin(`${((e.clientX - r.left) / r.width) * 100}% ${((e.clientY - r.top) / r.height) * 100}%`); }}
        onMouseLeave={() => setZoom(false)}
        role="button" tabIndex={0} aria-label={zoom ? 'Zoom out' : 'Zoom in'}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setZoom((z) => !z); } if (e.key === 'ArrowRight') step(1); if (e.key === 'ArrowLeft') step(-1); }}
      >
        <img src={imageUrl(cur.key, '1400')} srcSet={`${imageUrl(cur.key, '800')} 800w, ${imageUrl(cur.key, '1400')} 1400w`} sizes="(max-width: 900px) 100vw, 640px"
          alt={cur.alt || name} style={{ transformOrigin: origin }} width="1400" height="1400" />
        {images.length > 1 && (
          <div className="nav-arrows" onClick={(e) => e.stopPropagation()}>
            <button type="button" aria-label="Previous image" onClick={() => step(-1)}><ChevronLeft width="18" /></button>
            <button type="button" aria-label="Next image" onClick={() => step(1)}><ChevronRight width="18" /></button>
          </div>
        )}
      </div>
    </div>
  );
}

function useVariantSelection(product) {
  const groups = useMemo(() => {
    if (!product) return [];
    const keys = [...new Set(product.variants.flatMap((v) => Object.keys(v.attributes || {})))].filter((k) => !HIDDEN_ATTRS.has(k));
    return keys.map((k) => ({ key: k, values: [...new Set(product.variants.map((v) => v.attributes?.[k]).filter(Boolean))] })).filter((g) => g.values.length > 0);
  }, [product]);
  const initial = product?.variants.find((v) => v.isDefault && v.inStock) || product?.variants.find((v) => v.inStock) || product?.variants[0];
  const [variantId, setVariantId] = useState(initial?.id);
  useEffect(() => { setVariantId(initial?.id); }, [product?.id]);
  const variant = product?.variants.find((v) => v.id === variantId) || initial;
  const choose = (key, value) => {
    const want = { ...(variant?.attributes || {}), [key]: value };
    const exact = product.variants.find((v) => groups.every((g) => v.attributes?.[g.key] === want[g.key]));
    const loose = product.variants.find((v) => v.attributes?.[key] === value);
    setVariantId((exact || loose).id);
  };
  return { groups, variant, choose, setVariantId };
}

export default function Product({ params }) {
  const { data, error, loading, reload } = useFetch(`/api/products/${params.slug}`);
  const product = data?.product;
  const { addToCart, toast, wishlist, toggleWishlist, customer, settings } = useStore();
  const { navigate } = useRouter();
  const { groups, variant, choose } = useVariantSelection(product);
  const [qty, setQty] = useState(1);
  const [busy, setBusy] = useState(false);
  const recentIds = useMemo(() => recentlyViewed().filter((id) => id !== product?.id).slice(0, 4), [product?.id]);
  const recent = useFetch(product && recentIds.length ? `/api/products?pageSize=4&ids=${recentIds.join(',')}` : null);
  usePageMeta(product?.seo.title, product?.seo.description);
  useEffect(() => { if (product) rememberViewed(product.id); }, [product]);
  useEffect(() => { setQty(1); }, [variant?.id]);

  const images = useMemo(() => {
    if (!product) return [];
    const own = product.images.filter((im) => im.variantId === variant?.id);
    const shared = product.images.filter((im) => im.variantId === null);
    return own.length || shared.length ? [...own, ...shared] : product.images;
  }, [product, variant?.id]);

  if (error) return error.status === 404
    ? <div className="shell"><Empty title="This product is not available" action={<Link className="btn" to="/shop">Browse the collection</Link>} /></div>
    : <ErrorState error={error} onRetry={reload} />;
  if (loading || !product) {
    return <div className="shell pdp"><div className="skeleton" style={{ aspectRatio: 1 }} /><div style={{ display: 'grid', gap: 16 }}><div className="skeleton" style={{ height: 48 }} /><div className="skeleton" style={{ height: 120 }} /></div></div>;
  }
  const wished = wishlist.has(product.id);
  const add = async (buyNow) => {
    setBusy(true);
    try {
      await addToCart(variant.id, qty, { open: !buyNow });
      if (buyNow) navigate('/checkout');
    } catch (e) { toast(e.message, 'error'); } finally { setBusy(false); }
  };
  const freeAbove = 99900;

  return (
    <>
      <div className="shell" style={{ paddingTop: 24 }}>
        <Breadcrumbs items={[{ label: 'Home', to: '/' }, { label: product.category.name, to: `/category/${product.category.slug}` }, { label: product.name }]} />
      </div>
      <div className="shell pdp">
        <Gallery images={images} name={product.name} />
        <div className="pdp-info">
          <div style={{ display: 'grid', gap: 12 }}>
            <span className="eyebrow">{product.category.name}{product.badge ? ` · ${product.badge}` : ''}</span>
            <h1>{product.name}</h1>
            {product.rating && <span className="small"><Stars value={product.rating.average} /> {product.rating.average} · {product.rating.count} review{product.rating.count > 1 ? 's' : ''}</span>}
          </div>
          <Price value={variant.price} compareAt={variant.compareAt} large />
          <span className="muted small" style={{ marginTop: -12 }}>Inclusive of all taxes</span>
          {product.shortDescription && <p className="short">{product.shortDescription}</p>}
          {variant.attributes?.notes && <p className="notes-line">{variant.attributes.notes}</p>}

          {groups.map((g) => (
            <div className="variant-group" key={g.key}>
              <span className="label">{g.key}<strong>{variant.attributes?.[g.key]}</strong></span>
              {g.values.length > 1 && (
                <div className="swatches">
                  {g.values.map((val) => {
                    const v = product.variants.find((x) => x.attributes?.[g.key] === val);
                    const img = product.images.find((im) => im.variantId === v?.id);
                    const anyStock = product.variants.some((x) => x.attributes?.[g.key] === val && x.inStock);
                    return (
                      <button key={val} type="button" className={`swatch${anyStock ? '' : ' unavailable'}`} aria-pressed={variant.attributes?.[g.key] === val} onClick={() => choose(g.key, val)}>
                        {img && g.key === 'scent' && <img src={imageUrl(img.key, 'sq300')} alt="" />}{val}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          ))}

          <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap', alignItems: 'center' }}>
            <span className={`stock-note${!variant.inStock ? ' out' : variant.lowStock ? ' low' : ''}`}>
              {!variant.inStock ? 'Out of stock' : variant.lowStock ? `Only ${variant.stock} left` : 'In stock, ready to ship'}
            </span>
            <span className="muted small">SKU {variant.sku}</span>
          </div>

          <div className="buy-row">
            <Qty value={qty} onChange={setQty} max={Math.max(1, Math.min(20, variant.stock))} />
            <button type="button" className="btn" disabled={!variant.inStock || busy} onClick={() => add(false)}>{busy ? <span className="spinner" /> : variant.inStock ? `Add to cart · ${money(variant.price * qty)}` : 'Sold out'}</button>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 12 }}>
            <button type="button" className="btn secondary" disabled={!variant.inStock || busy} onClick={() => add(true)}>Buy now</button>
            <button type="button" className="btn secondary" aria-pressed={wished} aria-label={wished ? 'Remove from wishlist' : 'Add to wishlist'}
              onClick={async () => { if (!customer) return navigate(`/account/login?next=/product/${product.slug}`); await toggleWishlist(product.id); }}>
              {wished ? <HeartFilled width="18" /> : <HeartIcon width="18" />}
            </button>
          </div>
          <div className="meta-list">
            <dt><TruckIcon width="16" /></dt><dd>Free standard delivery on orders above {money(freeAbove)}. Delivery options and charges are shown at checkout.</dd>
            <dt><ShieldIcon width="16" /></dt><dd>Secure checkout{settings?.payments?.mode === 'razorpay' ? ' via Razorpay — UPI, cards and netbanking' : ''}.</dd>
          </div>

          {product.benefits?.length > 0 && <div className="benefit-pills">{product.benefits.map((b) => <span key={b}>{b}</span>)}</div>}

          <div className="accordion">
            {product.description && <details open><summary>Description</summary><div className="body">{product.description}</div></details>}
            {product.ingredients && <details><summary>Ingredients</summary><div className="body">{product.ingredients}</div></details>}
            {product.usageInstructions && <details><summary>How to use</summary><div className="body">{product.usageInstructions}</div></details>}
            {product.specifications?.length > 0 && (
              <details><summary>Specifications</summary>
                <div className="body"><dl className="meta-list">{product.specifications.map((s) => <Fragment key={s.label}><dt>{s.label}</dt><dd>{s.value}</dd></Fragment>)}</dl></div>
              </details>
            )}
            <details><summary>Shipping &amp; returns</summary><div className="body">Orders are dispatched with tracking across India. See our <Link className="text-link" to="/policies/shipping">shipping policy</Link> and <Link className="text-link" to="/policies/returns">returns policy</Link>.</div></details>
          </div>
        </div>
      </div>

      <ReviewsBlock product={product} />

      {data.related?.length > 0 && (
        <section className="section band-beige">
          <div className="shell">
            <div className="section-head"><div><span className="eyebrow">You may also like</span><h2>Related products</h2></div></div>
            <ProductGrid products={data.related} four />
          </div>
        </section>
      )}
      {recent.data?.items?.length > 0 && (
        <section className="section">
          <div className="shell">
            <div className="section-head"><div><span className="eyebrow">Recently viewed</span><h2>Pick up where you left off</h2></div></div>
            <ProductGrid products={recent.data.items} four />
          </div>
        </section>
      )}
    </>
  );
}

function ReviewsBlock({ product }) {
  const { toast } = useStore();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ author_name: '', rating: 5, title: '', body: '' });
  const [busy, setBusy] = useState(false);
  return (
    <section className="section-tight">
      <div className="shell" style={{ display: 'grid', gap: 20 }}>
        <div className="section-head" style={{ marginBottom: 0 }}>
          <div><span className="eyebrow">Reviews</span><h2>{product.rating ? `${product.rating.average} out of 5` : 'No reviews yet'}</h2></div>
          <button type="button" className="btn secondary sm" onClick={() => setOpen((o) => !o)}>Write a review</button>
        </div>
        {open && (
          <form className="form-grid" style={{ maxWidth: 720 }} onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            try { toast((await post(`/api/products/${product.slug}/reviews`, form)).message, 'success'); setOpen(false); } catch (err) { toast(err.message, 'error'); } finally { setBusy(false); }
          }}>
            <div className="field"><label>Your name<input required value={form.author_name} onChange={(e) => setForm({ ...form, author_name: e.target.value })} /></label></div>
            <div className="field"><label>Rating<select value={form.rating} onChange={(e) => setForm({ ...form, rating: Number(e.target.value) })}>{[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n} star{n > 1 ? 's' : ''}</option>)}</select></label></div>
            <div className="field full"><label>Title (optional)<input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></label></div>
            <div className="field full"><label>Your review<textarea required minLength={10} value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} /></label></div>
            <div className="full"><button className="btn" disabled={busy}>Submit review</button> <span className="muted small">Reviews are published after moderation.</span></div>
          </form>
        )}
        {product.reviews?.length > 0 && (
          <div className="reviews-grid">
            {product.reviews.map((r) => (
              <figure className="review-card" key={r.id}>
                <Stars value={r.rating} />
                {r.title && <strong>{r.title}</strong>}
                <p className="small" style={{ margin: 0 }}>{r.body}</p>
                <figcaption className="small muted">— {r.author_name}</figcaption>
              </figure>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
