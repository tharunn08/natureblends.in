import { useState } from 'react';
import { Link, useRouter } from '../lib/router.jsx';
import { money, imageUrl, srcSet } from '../lib/format.js';
import { useStore } from '../store/StoreContext.jsx';
import { HeartIcon, HeartFilled } from './Icons.jsx';

export function Price({ value, compareAt, from, large }) {
  return (
    <span className={`price${large ? ' lg' : ''}`}>
      {from && <span className="from">From</span>}
      <span>{money(value)}</span>
      {compareAt && compareAt > value && <s aria-label={`was ${money(compareAt)}`}>{money(compareAt)}</s>}
    </span>
  );
}

export function ProductCard({ product, index = 0 }) {
  const { wishlist, toggleWishlist, customer, toast, addToCart } = useStore();
  const { navigate } = useRouter();
  const [busy, setBusy] = useState(false);
  const wished = wishlist.has(product.id);
  const href = `/product/${product.slug}`;
  const quickAdd = async () => {
    if (product.variantCount > 1) return navigate(href);
    setBusy(true);
    try { await addToCart(product.defaultVariantId, 1); } catch (e) { toast(e.message, 'error'); } finally { setBusy(false); }
  };
  return (
    <article className="card" style={{ animationDelay: `${Math.min(index, 8) * 40}ms` }}>
      <Link to={href} className="media" aria-label={product.name}>
        <img src={imageUrl(product.image?.key, 'sq600')} srcSet={srcSet(product.image?.key)} sizes="(max-width: 900px) 50vw, 300px" alt={product.image?.alt || product.name} loading={index < 4 ? 'eager' : 'lazy'} width="600" height="600" />
        {product.hoverImage && <img className="alt" src={imageUrl(product.hoverImage.key, 'sq600')} alt="" aria-hidden="true" loading="lazy" width="600" height="600" />}
        <span className="badges">
          {!product.inStock && <span className="badge out">Sold out</span>}
          {product.onSale && <span className="badge gold">Sale</span>}
          {product.badge && <span className="badge">{product.badge}</span>}
        </span>
      </Link>
      <button
        type="button"
        className="icon-btn wish"
        aria-label={wished ? 'Remove from wishlist' : 'Add to wishlist'}
        aria-pressed={wished}
        onClick={async () => {
          if (!customer) { toast('Sign in to save products to your wishlist.'); return navigate(`/account/login?next=${encodeURIComponent(href)}`); }
          await toggleWishlist(product.id);
        }}
      >
        {wished ? <HeartFilled style={{ color: 'var(--brown)' }} /> : <HeartIcon />}
      </button>
      {product.inStock && (
        <div className="quick">
          <button type="button" className="btn light block sm" onClick={quickAdd} disabled={busy}>
            {busy ? <span className="spinner" /> : product.variantCount > 1 ? 'Choose scent' : 'Add to cart'}
          </button>
        </div>
      )}
      <div className="info">
        <span className="cat">{product.category.name}</span>
        <h3><Link to={href}>{product.name}</Link></h3>
        {product.shortDescription && <p className="desc">{product.shortDescription}</p>}
        <Price value={product.priceFrom} compareAt={product.onSale ? product.regularFrom : null} from={product.priceVaries} />
      </div>
    </article>
  );
}

export function ProductGrid({ products, loading, count = 8, four }) {
  if (loading) {
    return (
      <div className={`product-grid${four ? ' four' : ''}`} aria-busy="true">
        {Array.from({ length: count }, (_, i) => (
          <div key={i} className="card"><div className="media skeleton" /><div className="skeleton" style={{ height: 14, width: '40%' }} /><div className="skeleton" style={{ height: 22, width: '80%' }} /></div>
        ))}
      </div>
    );
  }
  return (
    <div className={`product-grid${four ? ' four' : ''}`}>
      {products.map((p, i) => <ProductCard key={p.id} product={p} index={i} />)}
    </div>
  );
}

export function Breadcrumbs({ items }) {
  return (
    <nav aria-label="Breadcrumb" className="breadcrumbs">
      {items.map((it, i) => (
        <span key={it.label}>
          {it.to ? <Link to={it.to}>{it.label}</Link> : <span aria-current="page">{it.label}</span>}
          {i < items.length - 1 && <span aria-hidden="true"> / </span>}
        </span>
      ))}
    </nav>
  );
}

export function Empty({ title, children, action }) {
  return (
    <div className="empty">
      <img src="/brand/monogram.webp" alt="" />
      <h2>{title}</h2>
      {children && <p className="muted">{children}</p>}
      {action}
    </div>
  );
}

export function ErrorState({ error, onRetry }) {
  return (
    <div className="empty">
      <h2>Something went wrong</h2>
      <p className="muted">{error?.message || 'Please try again.'}</p>
      {onRetry && <button type="button" className="btn secondary" onClick={onRetry}>Try again</button>}
    </div>
  );
}

export function Qty({ value, onChange, min = 1, max = 20, label = 'Quantity' }) {
  return (
    <div className="qty" role="group" aria-label={label}>
      <button type="button" onClick={() => onChange(Math.max(min, value - 1))} aria-label="Decrease quantity" disabled={value <= min}>−</button>
      <input type="number" inputMode="numeric" value={value} min={min} max={max} aria-label={label}
        onChange={(e) => { const n = Number.parseInt(e.target.value, 10); if (!Number.isNaN(n)) onChange(Math.min(max, Math.max(min, n))); }} />
      <button type="button" onClick={() => onChange(Math.min(max, value + 1))} aria-label="Increase quantity" disabled={value >= max}>+</button>
    </div>
  );
}

export function Field({ label, error, children, full, hint }) {
  return (
    <div className={`field${error ? ' invalid' : ''}${full ? ' full' : ''}`}>
      <label>{label}{children}</label>
      {hint && !error && <span className="muted small">{hint}</span>}
      {error && <span className="err" role="alert">{error}</span>}
    </div>
  );
}

export function Stars({ value }) {
  const n = Math.round(value);
  return <span className="stars" aria-label={`${value} out of 5`}>{'★'.repeat(n)}{'☆'.repeat(5 - n)}</span>;
}
