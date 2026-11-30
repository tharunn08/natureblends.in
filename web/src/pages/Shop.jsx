import { useState } from 'react';
import { useQueryState, useRouter } from '../lib/router.jsx';
import { qs } from '../lib/api.js';
import { money, rupeesToPaise } from '../lib/format.js';
import { useFetch, usePageMeta } from '../store/StoreContext.jsx';
import { ProductGrid, Breadcrumbs, Empty, ErrorState } from '../components/ui.jsx';
import { FilterIcon } from '../components/Icons.jsx';

const SORTS = [
  ['featured', 'Featured'], ['best_selling', 'Best selling'], ['newest', 'Newest'], ['price_asc', 'Price: low to high'], ['price_desc', 'Price: high to low'], ['name', 'Name A–Z'],
];

/** Shop, category and search pages share one listing with URL-driven filters (shareable, back-button friendly). */
export default function Shop({ params, mode }) {
  const [query, setQuery] = useQueryState();
  const { navigate } = useRouter();
  const category = mode === 'category' ? params.slug : query.get('category') || '';
  const q = query.get('q') || '';
  const sort = query.get('sort') || 'featured';
  const page = Number(query.get('page') || 1);
  const inStock = query.get('inStock') === '1';
  const minPrice = query.get('min');
  const maxPrice = query.get('max');
  const [open, setOpen] = useState(false);
  const [priceDraft, setPriceDraft] = useState({ min: minPrice ? minPrice / 100 : '', max: maxPrice ? maxPrice / 100 : '' });

  const cats = useFetch('/api/categories');
  const list = useFetch(`/api/products${qs({ category, q, sort, page, inStock: inStock ? 1 : '', minPrice, maxPrice, pageSize: 24 })}`);
  const current = cats.data?.categories.find((c) => c.slug === category);
  const title = mode === 'search' ? (q ? `Results for “${q}”` : 'Search') : current?.name || 'Shop all';
  usePageMeta(current?.seoTitle || title, current?.seoDescription || current?.description || 'Shop Nature Blends sacred dhoop, gomaya dhoop batti, dhoop cups, japa mala and car fragrance.');

  const setCategory = (slug) => {
    if (mode === 'category') navigate(slug ? `/category/${slug}` : '/shop', { scroll: false });
    else setQuery({ category: slug || null, page: null });
  };
  const totalPages = list.data ? Math.ceil(list.data.total / list.data.pageSize) : 1;
  const chips = [
    inStock && { label: 'In stock', clear: { inStock: null } },
    (minPrice || maxPrice) && { label: `${minPrice ? money(+minPrice) : '₹0'} – ${maxPrice ? money(+maxPrice) : 'any'}`, clear: { min: null, max: null } },
    q && mode !== 'search' && { label: `“${q}”`, clear: { q: null } },
  ].filter(Boolean);

  return (
    <>
      <div className="page-head">
        <div className="shell">
          <Breadcrumbs items={[{ label: 'Home', to: '/' }, ...(current ? [{ label: 'Shop', to: '/shop' }, { label: current.name }] : [{ label: title }])]} />
          <h1>{title}</h1>
          {current?.description && <p className="lede" style={{ marginTop: 12 }}>{current.description}</p>}
        </div>
      </div>
      <div className="shell listing">
        <aside className={`filters${open ? ' open' : ''}`} aria-label="Filters">
          <div>
            <h4>Category</h4>
            <ul className="filter-list">
              <li><button type="button" aria-pressed={!category} onClick={() => setCategory('')}><span>All products</span></button></li>
              {cats.data?.categories.map((c) => (
                <li key={c.slug}><button type="button" aria-pressed={category === c.slug} onClick={() => setCategory(c.slug)}><span>{c.name}</span><span className="muted">{c.productCount}</span></button></li>
              ))}
            </ul>
          </div>
          <div>
            <h4>Price (₹)</h4>
            <form className="price-inputs" onSubmit={(e) => { e.preventDefault(); setQuery({ min: priceDraft.min ? rupeesToPaise(priceDraft.min) : null, max: priceDraft.max ? rupeesToPaise(priceDraft.max) : null, page: null }); }}>
              <input inputMode="numeric" placeholder="Min" value={priceDraft.min} onChange={(e) => setPriceDraft((d) => ({ ...d, min: e.target.value }))} aria-label="Minimum price" />
              <input inputMode="numeric" placeholder="Max" value={priceDraft.max} onChange={(e) => setPriceDraft((d) => ({ ...d, max: e.target.value }))} aria-label="Maximum price" />
              <button className="btn secondary sm" style={{ gridColumn: '1 / -1' }}>Apply</button>
            </form>
          </div>
          <div>
            <h4>Availability</h4>
            <label className="check"><input type="checkbox" checked={inStock} onChange={(e) => setQuery({ inStock: e.target.checked ? '1' : null, page: null })} /> In stock only</label>
          </div>
        </aside>
        <div>
          <div className="toolbar">
            <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
              <button type="button" className="btn secondary sm filter-toggle" onClick={() => setOpen((o) => !o)} aria-expanded={open}><FilterIcon width="16" /> Filters</button>
              <span className="muted small">{list.data ? `${list.data.total} product${list.data.total === 1 ? '' : 's'}` : ' '}</span>
              <div className="chips">
                {chips.map((c) => <span key={c.label} className="chip">{c.label}<button type="button" aria-label={`Remove ${c.label}`} onClick={() => setQuery({ ...c.clear, page: null })}>×</button></span>)}
              </div>
            </div>
            <label className="small muted">Sort&nbsp;
              <select value={sort} onChange={(e) => setQuery({ sort: e.target.value, page: null })}>
                {SORTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </label>
          </div>
          {list.error ? <ErrorState error={list.error} onRetry={list.reload} />
            : list.data && !list.data.items.length && !list.loading ? (
              <Empty title="Nothing matches yet" action={<button type="button" className="btn secondary" onClick={() => setQuery({ q: null, min: null, max: null, inStock: null, category: null })}>Clear filters</button>}>
                Try a different search or remove a filter.
              </Empty>
            ) : <ProductGrid products={list.data?.items || []} loading={list.loading && !list.data} count={9} />}
          {totalPages > 1 && (
            <nav className="pagination" aria-label="Pages">
              {Array.from({ length: totalPages }, (_, i) => i + 1).map((n) => (
                <button key={n} type="button" aria-current={n === page ? 'page' : undefined} onClick={() => { setQuery({ page: n === 1 ? null : n }); window.scrollTo({ top: 0 }); }}>{n}</button>
              ))}
            </nav>
          )}
        </div>
      </div>
    </>
  );
}
