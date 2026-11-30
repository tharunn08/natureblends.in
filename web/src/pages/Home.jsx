import { useState } from 'react';
import { Link } from '../lib/router.jsx';
import { post } from '../lib/api.js';
import { imageUrl } from '../lib/format.js';
import { useFetch, useStore, usePageMeta } from '../store/StoreContext.jsx';
import { ProductGrid, ProductCard, Stars } from '../components/ui.jsx';
import { LeafIcon, TruckIcon, ShieldIcon, FlameIcon, CheckIcon } from '../components/Icons.jsx';

function Hero({ home }) {
  return (
    <section className="hero">
      <div className="hero-grid">
        <div className="hero-copy">
          <span className="eyebrow">{home.hero_eyebrow}</span>
          <h1>Rooted in nature, <em>blended with care.</em></h1>
          <p className="lede">{home.hero_subtitle}</p>
          <div className="hero-actions">
            <Link to={home.hero_cta_link || '/shop'} className="btn">{home.hero_cta_label || 'Shop the collection'}</Link>
            <Link to="/category/sacred-dhoop" className="btn secondary">Sacred Dhoop</Link>
          </div>
          <div className="hero-trust">
            <span><LeafIcon /> Traditional ingredients</span>
            <span><TruckIcon /> Pan-India delivery</span>
            <span><ShieldIcon /> Secure checkout</span>
          </div>
        </div>
        <div className="hero-media">
          <img src={imageUrl(home.hero_image_key || 'products/divya-oud-sacred-dhoop', '1400')} alt="Divya Oud Sacred Dhoop in a reusable glass jar" fetchpriority="high" width="1400" height="1400" />
          <div className="hero-badge">
            <span className="eyebrow plain" style={{ color: 'var(--gold)' }}>Premium</span>
            <strong>Divya Oud Sacred Dhoop</strong>
            <Link to="/product/divya-oud-sacred-dhoop" className="text-link small">Discover</Link>
          </div>
        </div>
      </div>
    </section>
  );
}

function Categories({ categories }) {
  if (!categories?.length) return null;
  return (
    <section className="section">
      <div className="shell">
        <div className="section-head">
          <div><span className="eyebrow">The collection</span><h2>Six ways to bring nature home</h2></div>
          <Link to="/shop" className="text-link">Shop all products</Link>
        </div>
        <div className="cat-grid">
          {categories.map((c) => (
            <Link key={c.slug} to={`/category/${c.slug}`} className="cat-tile">
              <div className="img"><img src={imageUrl(c.image?.key, 'sq600')} alt={c.name} loading="lazy" width="600" height="600" /></div>
              <div><h3>{c.name}</h3><span className="meta">{c.productCount} {c.productCount === 1 ? 'product' : 'products'}</span></div>
            </Link>
          ))}
        </div>
      </div>
    </section>
  );
}

function Collection({ eyebrow, title, body, link, linkLabel, products, tone }) {
  if (!products?.length) return null;
  return (
    <section className={`section ${tone || ''}`}>
      <div className="shell collection-split">
        <div className="intro">
          <span className="eyebrow">{eyebrow}</span>
          <h2>{title}</h2>
          <div className="gold-rule" />
          <p className="lede">{body}</p>
          <Link to={link} className="btn secondary" style={{ alignSelf: 'start' }}>{linkLabel}</Link>
        </div>
        <div className="product-grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))' }}>
          {products.slice(0, 4).map((p, i) => <ProductCard key={p.id} product={p} index={i} />)}
        </div>
      </div>
    </section>
  );
}

function Newsletter() {
  const { toast } = useStore();
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <section className="section band-beige">
      <div className="shell newsletter">
        <div>
          <span className="eyebrow">Stay rooted</span>
          <h2 style={{ marginTop: 12 }}>New blends and rituals, now and then.</h2>
        </div>
        <form className="inline-form" onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try { toast((await post('/api/newsletter', { email })).message, 'success'); setEmail(''); } catch (err) { toast(err.message, 'error'); } finally { setBusy(false); }
        }}>
          <input type="email" required placeholder="Your email address" value={email} onChange={(e) => setEmail(e.target.value)} aria-label="Email address" />
          <button className="btn" disabled={busy}>{busy ? <span className="spinner" /> : 'Subscribe'}</button>
        </form>
      </div>
    </section>
  );
}

export default function Home() {
  const { settings } = useStore();
  const { data, loading } = useFetch('/api/home');
  const all = useFetch('/api/products?pageSize=48');
  usePageMeta('Nature Blends — Rooted in nature, blended with care.', settings?.home?.hero_subtitle);
  if (!settings) return <div className="hero skeleton" style={{ minHeight: '70vh' }} />;
  const home = settings.home || {};
  const by = (slug) => (all.data?.items || []).filter((p) => p.category.slug === slug);

  return (
    <>
      <Hero home={home} />
      <section className="section-tight">
        <div className="shell feature-row">
          <div><FlameIcon /><strong>Slow-burning dhoop</strong><span>For daily pooja, meditation and a calm home.</span></div>
          <div><LeafIcon /><strong>Gomaya from Desi cows</strong><span>Held in deep reverence in Indian tradition.</span></div>
          <div><TruckIcon /><strong>Delivered across India</strong><span>Tracked shipping on every order.</span></div>
          <div><ShieldIcon /><strong>Secure payments</strong><span>Prices inclusive of GST, no surprises.</span></div>
        </div>
      </section>
      <Categories categories={data?.categories} />

      <section className="section band-beige" style={{ paddingTop: 72 }}>
        <div className="shell">
          <div className="section-head">
            <div><span className="eyebrow">Featured</span><h2>Chosen for your rituals</h2></div>
            <Link to="/shop" className="text-link">View all</Link>
          </div>
          <ProductGrid products={data?.featured || []} loading={loading} count={4} four />
        </div>
      </section>

      <Collection eyebrow="A · Sacred Dhoop" title="Sacred Dhoop" body="Six slow-burning blends in reusable glass jars — for daily pooja, meditation and a calm home."
        link="/category/sacred-dhoop" linkLabel="Explore Sacred Dhoop" products={by('sacred-dhoop')} />

      <section className="section band-green">
        <div className="shell story-grid">
          <div className="img-stack">
            <img src={imageUrl('products/gomaya-sambrani-dhoop-cups', '800')} alt="Gomaya Sambrani dhoop cup smouldering beside its box" />
            <img src={imageUrl('products/gayatri-japamala', '800')} alt="Gayatri JapaMala pack" />
          </div>
          <div>
            <span className="eyebrow">Why Nature Blends</span>
            <h2 style={{ marginTop: 14 }}>{home.story_title || 'Everyday rituals, made pure again.'}</h2>
            <div className="gold-rule" />
            <p style={{ color: '#dcd0bb', maxWidth: '52ch' }}>{home.story_body}</p>
            <ul className="promise-list">
              {(settings.promises || []).map((p) => <li key={p}><CheckIcon />{p}</li>)}
            </ul>
            <p className="small" style={{ color: '#b9ad98', marginTop: 16 }}>Promises as printed on our packs.</p>
          </div>
        </div>
      </section>

      <Collection eyebrow="B · Gomaya" title="The Gomaya range" body="Ready-to-light dhoop cups in boxes of 12, gomaya dhoop batti made with sambrani or neem, and a 108-bead Gomaya japa mala."
        link="/category/dhoop-cups" linkLabel="Explore Dhoop Cups" products={[...by('dhoop-cups').slice(0, 2), ...by('gomaya-dhoop-batti').slice(0, 1), ...by('japa-mala')]} />

      <Collection eyebrow="C · Car Fragrance" title="Car Fragrance" body="Nine scents in three formats: hang a diffuser, or pair a spray with its matching card." tone="band-beige"
        link="/category/hanging-car-diffusers" linkLabel="Explore Car Fragrance" products={[...by('hanging-car-diffusers'), ...by('car-perfume-spray-cards')]} />

      {data?.bestSellers?.length > 0 && (
        <section className="section">
          <div className="shell">
            <div className="section-head"><div><span className="eyebrow">Best sellers</span><h2>Most loved this season</h2></div></div>
            <ProductGrid products={data.bestSellers.slice(0, 4)} four />
          </div>
        </section>
      )}

      {data?.reviews?.length > 0 && (
        <section className="section">
          <div className="shell">
            <div className="section-head"><div><span className="eyebrow">Kind words</span><h2>From our customers</h2></div></div>
            <div className="reviews-grid">
              {data.reviews.slice(0, 3).map((r) => (
                <figure className="review-card" key={`${r.author_name}-${r.created_at}`}>
                  <Stars value={r.rating} />
                  <blockquote>“{r.title || r.body}”</blockquote>
                  {r.title && <p className="small muted">{r.body}</p>}
                  <figcaption className="small">— {r.author_name}, on <Link className="text-link" to={`/product/${r.slug}`}>{r.product_name}</Link></figcaption>
                </figure>
              ))}
            </div>
          </div>
        </section>
      )}
      <Newsletter />
    </>
  );
}
