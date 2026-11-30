import { useEffect, useMemo, useState } from 'react';
import { Link, useRouter, useQueryState } from '../lib/router.jsx';
import { get, post, put, patch, del, api, qs } from '../lib/api.js';
import { useFetch } from '../store/StoreContext.jsx';
import { money, imageUrl, dateTime, paiseToRupees, rupeesToPaise, count } from '../lib/format.js';
import { PageHead, Status, Skel, Dialog, Confirm, Field, useAdmin, downloadCsv } from './ui.jsx';
import { EmptyChart } from './charts.jsx';

/* ───────── Products list ───────── */

export default function Products() {
  const [q, setQ] = useQueryState();
  const { can } = useAdmin();
  const { navigate } = useRouter();
  const filters = { q: q.get('q') || '', status: q.get('status') || 'all', stock: q.get('stock') || 'all', category: q.get('category') || '' };
  const { data, loading } = useFetch(`/api/admin/products${qs(filters)}`);
  const cats = useFetch('/api/admin/categories');
  const [search, setSearch] = useState(filters.q);
  return (
    <>
      <PageHead title="Products" sub={data ? `${data.products.length} products · prices and stock are stored in MySQL and editable here` : ''}>
        {can('export') && <button type="button" className="a-btn sec" onClick={() => downloadCsv('/api/admin/products-export.csv')}>Export CSV</button>}
        {can('catalog:write') && <Link className="a-btn" to="/admin/products/new">New product</Link>}
      </PageHead>
      <div className="filters-row">
        <form onSubmit={(e) => { e.preventDefault(); setQ({ q: search || null }); }}><input className="a-input" type="search" placeholder="Search name or SKU" value={search} onChange={(e) => setSearch(e.target.value)} /></form>
        <select className="a-select" value={filters.category} onChange={(e) => setQ({ category: e.target.value || null })}><option value="">All categories</option>{cats.data?.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
        <div className="seg">{['all', 'active', 'draft', 'archived'].map((s) => <button key={s} type="button" aria-pressed={filters.status === s} onClick={() => setQ({ status: s === 'all' ? null : s })}>{s[0].toUpperCase() + s.slice(1)}</button>)}</div>
        <div className="seg">{[['all', 'Any stock'], ['low', 'Low'], ['out', 'Out']].map(([s, l]) => <button key={s} type="button" aria-pressed={filters.stock === s} onClick={() => setQ({ stock: s === 'all' ? null : s })}>{l}</button>)}</div>
      </div>
      <div className="a-card flush">
        {loading && !data ? <Skel h={360} /> : !data?.products.length ? <div style={{ padding: 20 }}><EmptyChart title="No products match these filters" /></div> : (
          <div className="a-table-wrap"><table className="a-table">
            <thead><tr><th>Product</th><th>Category</th><th className="num">Price</th><th className="num">Variants</th><th className="num">Stock</th><th className="num">Images</th><th>Status</th><th>Updated</th></tr></thead>
            <tbody>{data.products.map((p) => (
              <tr key={p.id} className="clickable" onClick={() => navigate(`/admin/products/${p.id}`)}>
                <td><div className="cell-product"><img className="thumb" src={imageUrl(p.image_key, 'sq300')} alt="" /><div><Link className="strong" to={`/admin/products/${p.id}`} onClick={(e) => e.stopPropagation()}>{p.name}</Link>{p.badge && <div className="muted" style={{ fontSize: '.74rem' }}>{p.badge}</div>}</div></div></td>
                <td className="muted">{p.category}</td>
                <td className="num">{p.price_min === null ? '—' : p.price_min === p.price_max ? money(p.price_min) : `${money(p.price_min)} – ${money(p.price_max)}`}</td>
                <td className="num">{p.active_variants}/{p.variants}</td>
                <td className="num">{count(p.stock)} {Number(p.low_variants) > 0 && <Status value="low" label={`${p.low_variants} low`} />}</td>
                <td className="num">{p.images}</td>
                <td><Status value={p.status} label={p.status[0].toUpperCase() + p.status.slice(1)} />{!p.is_visible && <span className="muted"> · hidden</span>}{p.is_featured ? <span className="muted"> · featured</span> : null}</td>
                <td className="muted">{dateTime(p.updated_at)}</td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </div>
    </>
  );
}

/* ───────── Product editor ───────── */

const blankProduct = { name: '', slug: '', category_id: '', badge: '', short_description: '', description: '', benefits: [], ingredients: '', usage_instructions: '', specifications: [], status: 'draft', is_visible: true, is_featured: false, tax_rate_bps: '', hsn_code: '', weight_grams: '', length_mm: '', width_mm: '', height_mm: '', seo_title: '', seo_description: '' };
const nn = (v) => (v === '' || v === undefined ? null : v);

export function ProductEditor({ params }) {
  const isNew = !params.id;
  const { navigate } = useRouter();
  const { toast, can } = useAdmin();
  const cats = useFetch('/api/admin/categories');
  const [p, setP] = useState(isNew ? blankProduct : null);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [tab, setTab] = useState('details');
  const [priceRupees, setPriceRupees] = useState('');

  const load = () => get(`/api/admin/products/${params.id}`).then((r) => setP(r.product)).catch((e) => toast(e.message, 'error'));
  useEffect(() => { if (!isNew) load(); }, [params.id]);
  if (!p) return <Skel h={500} />;
  const set = (k) => (e) => setP({ ...p, [k]: e?.target ? (e.target.type === 'checkbox' ? e.target.checked : e.target.value) : e });

  const save = async () => {
    setSaving(true); setErrors({});
    const body = {
      ...Object.fromEntries(Object.keys(blankProduct).map((k) => [k, p[k]])),
      category_id: Number(p.category_id), slug: p.slug || undefined, is_visible: !!p.is_visible, is_featured: !!p.is_featured,
      badge: nn(p.badge), tax_rate_bps: nn(p.tax_rate_bps), hsn_code: nn(p.hsn_code), weight_grams: nn(p.weight_grams), length_mm: nn(p.length_mm), width_mm: nn(p.width_mm), height_mm: nn(p.height_mm),
      benefits: (p.benefits || []).filter(Boolean), specifications: (p.specifications || []).filter((s) => s.label),
    };
    try {
      if (isNew) {
        const r = await post('/api/admin/products', { ...body, variant: priceRupees ? { sku: `NB-${(body.slug || body.name).toUpperCase().replace(/[^A-Z0-9]+/g, '-').slice(0, 40)}`, name: 'Default', attributes: {}, price_paise: rupeesToPaise(priceRupees), is_default: true, is_active: true, low_stock_threshold: 10, sort_order: 0 } : undefined });
        toast('Product created.', 'success');
        navigate(`/admin/products/${r.product.id}`);
      } else {
        setP((await put(`/api/admin/products/${p.id}`, body)).product);
        toast('Product saved — the storefront updates immediately.', 'success');
      }
    } catch (e) { setErrors(e.fields || {}); toast(e.message, 'error'); } finally { setSaving(false); }
  };
  const ro = !can('catalog:write');

  return (
    <>
      <PageHead title={isNew ? 'New product' : p.name} sub={isNew ? 'Create the product, then add variants, prices and images.' : <>/{p.slug} · <a href={`/product/${p.slug}`} target="_blank" rel="noopener noreferrer" style={{ textDecoration: 'underline' }}>View on store</a></>}>
        <Link className="a-btn sec" to="/admin/products">Back</Link>
        {!ro && <button type="button" className="a-btn" onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Save product'}</button>}
      </PageHead>
      {!isNew && (
        <div className="ws-tabs" role="tablist">
          {[['details', 'Details'], ['variants', `Variants & pricing (${p.variants.length})`], ['images', `Images (${p.images.length})`], ['seo', 'SEO']].map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{l}</button>)}
        </div>
      )}
      {(isNew || tab === 'details') && (
        <div className="g-12">
          <div className="a-card c-8">
            <div className="a-form">
              <Field label="Product name" error={errors.name} full><input className="a-input" value={p.name} onChange={set('name')} disabled={ro} /></Field>
              <Field label="URL slug" hint="Leave blank to generate from the name" error={errors.slug}><input className="a-input" value={p.slug || ''} onChange={set('slug')} disabled={ro} /></Field>
              <Field label="Category" error={errors.category_id}><select className="a-select" value={p.category_id} onChange={set('category_id')} disabled={ro}><option value="">Choose…</option>{cats.data?.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
              <Field label="Short description" full error={errors.short_description}><input className="a-input" value={p.short_description || ''} onChange={set('short_description')} maxLength={400} disabled={ro} /></Field>
              <Field label="Full description" full><textarea className="a-textarea" rows={5} value={p.description || ''} onChange={set('description')} disabled={ro} /></Field>
              <Field label="Ingredients" hint="Only what is verified on the pack or confirmed by the manufacturer" full><textarea className="a-textarea" rows={2} value={p.ingredients || ''} onChange={set('ingredients')} disabled={ro} /></Field>
              <Field label="Usage instructions" full><textarea className="a-textarea" rows={3} value={p.usage_instructions || ''} onChange={set('usage_instructions')} disabled={ro} /></Field>
              <Field label="Benefits (one per line)" full><textarea className="a-textarea" rows={3} value={(p.benefits || []).join('\n')} onChange={(e) => setP({ ...p, benefits: e.target.value.split('\n') })} disabled={ro} /></Field>
              <div className="full">
                <div className="a-field"><span>Specifications</span></div>
                {(p.specifications || []).map((s, i) => (
                  <div key={i} style={{ display: 'grid', gridTemplateColumns: '1fr 2fr auto', gap: 8, marginTop: 6 }}>
                    <input className="a-input" placeholder="Label" value={s.label} onChange={(e) => { const sp = [...p.specifications]; sp[i] = { ...s, label: e.target.value }; setP({ ...p, specifications: sp }); }} disabled={ro} />
                    <input className="a-input" placeholder="Value (blank = hidden on store)" value={s.value} onChange={(e) => { const sp = [...p.specifications]; sp[i] = { ...s, value: e.target.value }; setP({ ...p, specifications: sp }); }} disabled={ro} />
                    <button type="button" className="a-btn ghost sm" onClick={() => setP({ ...p, specifications: p.specifications.filter((_, j) => j !== i) })} disabled={ro}>Remove</button>
                  </div>
                ))}
                {!ro && <button type="button" className="a-btn sec sm" style={{ marginTop: 8 }} onClick={() => setP({ ...p, specifications: [...(p.specifications || []), { label: '', value: '' }] })}>Add specification</button>}
              </div>
            </div>
          </div>
          <div className="c-4 g">
            <div className="a-card g" style={{ gap: 12 }}>
              <Field label="Status"><select className="a-select" value={p.status} onChange={set('status')} disabled={ro}><option value="draft">Draft (hidden)</option><option value="active">Active</option><option value="archived">Archived</option></select></Field>
              <label className="a-check"><input type="checkbox" checked={!!p.is_visible} onChange={set('is_visible')} disabled={ro} /> Visible in the store</label>
              <label className="a-check"><input type="checkbox" checked={!!p.is_featured} onChange={set('is_featured')} disabled={ro} /> Featured on homepage</label>
              <Field label="Badge" hint="e.g. Premium, New"><input className="a-input" value={p.badge || ''} onChange={set('badge')} disabled={ro} /></Field>
              {isNew && <Field label="Starting price (₹)" hint="Creates a default variant; edit variants after saving"><input className="a-input" inputMode="decimal" value={priceRupees} onChange={(e) => setPriceRupees(e.target.value)} /></Field>}
            </div>
            <div className="a-card a-form" style={{ gridTemplateColumns: '1fr 1fr' }}>
              <Field label="GST rate (%)" hint="Blank = store default"><input className="a-input" inputMode="decimal" value={p.tax_rate_bps === null || p.tax_rate_bps === '' ? '' : p.tax_rate_bps / 100} onChange={(e) => setP({ ...p, tax_rate_bps: e.target.value === '' ? '' : Math.round(Number(e.target.value) * 100) })} disabled={ro} /></Field>
              <Field label="HSN code"><input className="a-input" value={p.hsn_code || ''} onChange={set('hsn_code')} disabled={ro} /></Field>
              <Field label="Weight (g)"><input className="a-input" inputMode="numeric" value={p.weight_grams ?? ''} onChange={set('weight_grams')} disabled={ro} /></Field>
              <Field label="L × W × H (mm)"><span style={{ display: 'flex', gap: 4 }}>{['length_mm', 'width_mm', 'height_mm'].map((k) => <input key={k} className="a-input" style={{ width: '33%' }} inputMode="numeric" value={p[k] ?? ''} onChange={set(k)} disabled={ro} />)}</span></Field>
            </div>
          </div>
        </div>
      )}
      {!isNew && tab === 'variants' && <Variants product={p} reload={load} />}
      {!isNew && tab === 'images' && <Images product={p} setProduct={setP} />}
      {!isNew && tab === 'seo' && (
        <div className="a-card a-form">
          <Field label="SEO title" hint={`${(p.seo_title || '').length}/60 recommended`} full><input className="a-input" value={p.seo_title || ''} onChange={set('seo_title')} disabled={ro} /></Field>
          <Field label="Meta description" hint={`${(p.seo_description || '').length}/155 recommended`} full><textarea className="a-textarea" rows={3} value={p.seo_description || ''} onChange={set('seo_description')} disabled={ro} /></Field>
          <div className="full a-banner info">Product, breadcrumb and organisation structured data are generated automatically from real product data. Ratings appear only when approved reviews exist.</div>
        </div>
      )}
    </>
  );
}

function Variants({ product, reload }) {
  const { toast, can } = useAdmin();
  const [edit, setEdit] = useState(null);
  const [history, setHistory] = useState(null);
  const blank = { sku: '', name: '', attributes: {}, price: '', sale: '', compare: '', low_stock_threshold: 10, is_active: true, is_default: false, sort_order: product.variants.length };
  const open = (v) => setEdit(v ? { ...v, price: paiseToRupees(v.price_paise), sale: paiseToRupees(v.sale_price_paise), compare: paiseToRupees(v.compare_at_paise), attrText: Object.entries(v.attributes || {}).filter(([, val]) => val !== null).map(([k, val]) => `${k}=${val}`).join('\n') } : { ...blank, attrText: '' });
  const save = async () => {
    const attributes = Object.fromEntries((edit.attrText || '').split('\n').map((l) => l.split('=')).filter((x) => x[0]?.trim()).map(([k, ...v]) => [k.trim(), v.join('=').trim()]));
    const body = {
      sku: edit.sku, name: edit.name, attributes, price_paise: rupeesToPaise(edit.price), sale_price_paise: edit.sale === '' ? null : rupeesToPaise(edit.sale), compare_at_paise: edit.compare === '' ? null : rupeesToPaise(edit.compare),
      low_stock_threshold: Number(edit.low_stock_threshold), is_active: !!edit.is_active, is_default: !!edit.is_default, sort_order: Number(edit.sort_order) || 0,
    };
    try {
      if (edit.id) await put(`/api/admin/variants/${edit.id}`, body); else await post(`/api/admin/products/${product.id}/variants`, body);
      toast('Variant saved. Prices update on listing, product page, cart and checkout immediately.', 'success');
      setEdit(null); reload();
    } catch (e) { toast(e.fields ? Object.values(e.fields)[0] : e.message, 'error'); }
  };
  return (
    <div className="a-card flush">
      <div className="a-card-head"><div><h3>Variants &amp; pricing</h3><div className="sub">Orders keep a price snapshot — changing a price never alters past orders.</div></div>{can('catalog:write') && <button type="button" className="a-btn sm" onClick={() => open(null)}>Add variant</button>}</div>
      <table className="a-table">
        <thead><tr><th>Variant</th><th>SKU</th><th className="num">Price</th><th className="num">Sale</th><th className="num">Stock</th><th>Status</th><th /></tr></thead>
        <tbody>{product.variants.map((v) => (
          <tr key={v.id}>
            <td><span className="strong">{v.name}</span>{v.is_default ? <span className="muted"> · default</span> : null}<div className="muted" style={{ fontSize: '.74rem' }}>{Object.entries(v.attributes || {}).filter(([k, x]) => x && k !== 'notes').map(([k, x]) => `${k}: ${x}`).join(' · ')}</div></td>
            <td className="muted">{v.sku}</td>
            <td className="num strong">{money(v.price_paise)}</td>
            <td className="num">{v.sale_price_paise ? money(v.sale_price_paise) : '—'}</td>
            <td className="num"><Link to={`/admin/inventory?q=${encodeURIComponent(v.sku)}`}>{v.stock}</Link></td>
            <td>{v.is_active ? <Status value="active" label="Active" /> : <Status value="draft" label="Inactive" />}</td>
            <td className="num"><button type="button" className="a-btn ghost sm" onClick={() => open(v)}>Edit</button><button type="button" className="a-btn ghost sm" onClick={async () => setHistory({ v, rows: (await get(`/api/admin/variants/${v.id}/price-history`)).history })}>History</button></td>
          </tr>
        ))}</tbody>
      </table>
      {edit && (
        <Dialog title={edit.id ? `Edit ${edit.sku}` : 'New variant'} onClose={() => setEdit(null)} actions={<><button type="button" className="a-btn sec" onClick={() => setEdit(null)}>Cancel</button><button type="button" className="a-btn" onClick={save}>Save variant</button></>}>
          <div className="a-form">
            <Field label="Variant name"><input className="a-input" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
            <Field label="SKU"><input className="a-input" value={edit.sku} onChange={(e) => setEdit({ ...edit, sku: e.target.value.toUpperCase() })} /></Field>
            <Field label="Price (₹)"><input className="a-input" inputMode="decimal" value={edit.price} onChange={(e) => setEdit({ ...edit, price: e.target.value })} /></Field>
            <Field label="Sale price (₹)" hint="Blank = no sale"><input className="a-input" inputMode="decimal" value={edit.sale} onChange={(e) => setEdit({ ...edit, sale: e.target.value })} /></Field>
            <Field label="Compare-at price (₹)" hint="Optional strike-through MRP"><input className="a-input" inputMode="decimal" value={edit.compare} onChange={(e) => setEdit({ ...edit, compare: e.target.value })} /></Field>
            <Field label="Low-stock threshold"><input className="a-input" inputMode="numeric" value={edit.low_stock_threshold} onChange={(e) => setEdit({ ...edit, low_stock_threshold: e.target.value })} /></Field>
            <Field label="Attributes (key=value per line)" hint="e.g. scent=Chandan" full><textarea className="a-textarea" rows={3} value={edit.attrText} onChange={(e) => setEdit({ ...edit, attrText: e.target.value })} /></Field>
            <label className="a-check"><input type="checkbox" checked={!!edit.is_active} onChange={(e) => setEdit({ ...edit, is_active: e.target.checked })} /> Active (sellable)</label>
            <label className="a-check"><input type="checkbox" checked={!!edit.is_default} onChange={(e) => setEdit({ ...edit, is_default: e.target.checked })} /> Default variant</label>
          </div>
          {!edit.id && <p className="muted" style={{ margin: 0, fontSize: '.8rem' }}>Stock starts at 0 — add stock from Inventory so every unit is recorded in the movement log.</p>}
        </Dialog>
      )}
      {history && (
        <Dialog title={`Price history · ${history.v.sku}`} onClose={() => setHistory(null)} actions={<button type="button" className="a-btn sec" onClick={() => setHistory(null)}>Close</button>}>
          {history.rows.length ? <table className="a-table"><thead><tr><th>When</th><th className="num">Price</th><th className="num">Sale</th><th>By</th></tr></thead><tbody>
            {history.rows.map((h) => <tr key={h.id}><td className="muted">{dateTime(h.created_at)}</td><td className="num">{h.old_price_paise !== null ? `${money(h.old_price_paise)} → ` : ''}<strong>{money(h.new_price_paise)}</strong></td><td className="num">{h.new_sale_price_paise ? money(h.new_sale_price_paise) : '—'}</td><td className="muted">{h.admin_name || h.source}</td></tr>)}
          </tbody></table> : <EmptyChart title="No price changes recorded" />}
        </Dialog>
      )}
    </div>
  );
}

function Images({ product, setProduct }) {
  const { toast, can } = useAdmin();
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const [variantForUpload, setVariantForUpload] = useState('');
  const [confirmDel, setConfirmDel] = useState(null);
  const ro = !can('catalog:write');
  const upload = async (files) => {
    if (!files?.length) return;
    const fd = new FormData();
    for (const f of files) fd.append('images', f);
    if (variantForUpload) fd.append('variantId', variantForUpload);
    setBusy(true);
    try { setProduct((await api(`/api/admin/products/${product.id}/images`, { method: 'POST', form: fd })).product); toast('Images uploaded and optimised (WebP).', 'success'); } catch (e) { toast(e.message, 'error'); } finally { setBusy(false); }
  };
  const update = async (img, body) => { try { setProduct((await patch(`/api/admin/images/${img.id}`, body)).product); } catch (e) { toast(e.message, 'error'); } };
  const move = async (img, dir) => {
    const ids = product.images.map((i) => i.id);
    const i = ids.indexOf(img.id);
    const j = i + dir;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    setProduct((await post(`/api/admin/products/${product.id}/images/reorder`, { order: ids })).product);
  };
  const variantName = (id) => product.variants.find((v) => v.id === id)?.name;
  return (
    <div className="g">
      {!ro && (
        <label className={`dropzone${over ? ' over' : ''}`} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); upload(e.dataTransfer.files); }}>
          <input type="file" accept="image/jpeg,image/png,image/webp,image/avif" multiple hidden onChange={(e) => upload(e.target.files)} />
          {busy ? 'Uploading and optimising…' : <>Drop JPEG, PNG or WebP images here, or <u>browse</u>. Max 8 MB each. Images are stored in persistent storage and converted to WebP in four sizes.</>}
          <div style={{ marginTop: 10 }} onClick={(e) => e.preventDefault()}>
            <select className="a-select" value={variantForUpload} onChange={(e) => setVariantForUpload(e.target.value)} onClick={(e) => e.stopPropagation()}>
              <option value="">Assign new images to: all variants</option>
              {product.variants.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
            </select>
          </div>
        </label>
      )}
      {!product.images.length ? <EmptyChart title="No images yet" /> : (
        <div className="img-grid">
          {product.images.map((img, i) => (
            <div key={img.id} className={`img-tile${img.is_primary ? ' primary' : ''}`}>
              <img src={imageUrl(img.storage_key, 'sq300')} alt={img.alt_text || ''} />
              <div className="meta">
                <span>{img.is_primary ? <Status value="active" label="Primary" /> : null} <span className="muted">{img.variant_id ? variantName(img.variant_id) : 'All variants'}</span></span>
                <span className="muted" title={img.original_filename} style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{img.original_filename}</span>
                {!ro && <>
                  <input className="a-input" style={{ height: 30, fontSize: '.75rem' }} placeholder="Alt text" defaultValue={img.alt_text || ''} onBlur={(e) => e.target.value !== (img.alt_text || '') && update(img, { alt_text: e.target.value })} />
                  <select className="a-select" style={{ height: 30, fontSize: '.75rem' }} value={img.variant_id || ''} onChange={(e) => update(img, { variant_id: e.target.value ? Number(e.target.value) : null })}>
                    <option value="">All variants</option>{product.variants.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
                  </select>
                  <span style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                    {!img.is_primary && <button type="button" className="a-btn sec sm" onClick={() => update(img, { is_primary: true })}>Make primary</button>}
                    <button type="button" className="a-btn ghost sm" aria-label="Move earlier" disabled={i === 0} onClick={() => move(img, -1)}>←</button>
                    <button type="button" className="a-btn ghost sm" aria-label="Move later" disabled={i === product.images.length - 1} onClick={() => move(img, 1)}>→</button>
                    <a className="a-btn ghost sm" href={imageUrl(img.storage_key, '1400')} target="_blank" rel="noopener noreferrer">Preview</a>
                    <button type="button" className="a-btn ghost sm" style={{ color: 'var(--bad)' }} onClick={() => setConfirmDel(img)}>Delete</button>
                  </span>
                </>}
              </div>
            </div>
          ))}
        </div>
      )}
      {confirmDel && <Confirm title="Delete image?" danger confirmLabel="Delete image" body="The image is removed from this product. Files referenced by past orders are kept for order history." onClose={() => setConfirmDel(null)}
        onConfirm={async () => { try { setProduct((await del(`/api/admin/images/${confirmDel.id}`)).product); } catch (e) { toast(e.message, 'error'); } }} />}
    </div>
  );
}

/* ───────── Bulk pricing ───────── */

export function Pricing() {
  const { toast } = useAdmin();
  const { data, reload } = useFetch('/api/admin/pricing');
  const settings = useFetch('/api/admin/settings');
  const [sel, setSel] = useState(new Set());
  const [edits, setEdits] = useState({});
  const [bulk, setBulk] = useState({ mode: 'increase_percent', value: '', roundTo: 0 });
  const [filter, setFilter] = useState('');
  const rows = useMemo(() => (data?.variants || []).filter((v) => !filter || `${v.product_name} ${v.name} ${v.sku} ${v.category}`.toLowerCase().includes(filter.toLowerCase())), [data, filter]);
  if (!data) return <Skel h={400} />;
  const toggle = (id) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const saveRow = async (v) => {
    const e = edits[v.id];
    try {
      await patch(`/api/admin/variants/${v.id}/price`, { price_paise: rupeesToPaise(e.price ?? paiseToRupees(v.price_paise)), sale_price_paise: (e.sale ?? paiseToRupees(v.sale_price_paise)) === '' ? null : rupeesToPaise(e.sale ?? paiseToRupees(v.sale_price_paise)), compare_at_paise: v.compare_at_paise });
      setEdits((x) => { const n = { ...x }; delete n[v.id]; return n; });
      toast(`${v.sku} updated.`, 'success'); reload();
    } catch (err) { toast(err.fields ? Object.values(err.fields)[0] : err.message, 'error'); }
  };
  const applyBulk = async () => {
    const amountModes = ['set', 'increase_amount', 'decrease_amount'];
    try {
      const r = await post('/api/admin/pricing/bulk', { variantIds: [...sel], mode: bulk.mode, value: amountModes.includes(bulk.mode) ? rupeesToPaise(bulk.value) : Number(bulk.value || 0), roundTo: Number(bulk.roundTo) });
      toast(`${r.changed} price${r.changed === 1 ? '' : 's'} updated and logged.`, 'success'); setSel(new Set()); reload();
    } catch (e) { toast(e.message, 'error'); }
  };
  return (
    <>
      <PageHead title="Pricing" sub="Edit any price inline or in bulk. Every change is written to price history and the audit log." />
      {settings.data?.settings.pricing?.placeholder && <div className="a-banner warn">Prices are still development placeholders (except Gayatri JapaMala, ₹180 MRP from its pack). Set real prices, then mark them final in Settings → Pricing.</div>}
      <div className="ws-controls">
        <strong style={{ fontSize: '.85rem' }}>{sel.size} selected</strong>
        <select className="a-select" value={bulk.mode} onChange={(e) => setBulk({ ...bulk, mode: e.target.value })}>
          <option value="increase_percent">Increase by %</option><option value="decrease_percent">Decrease by %</option><option value="increase_amount">Increase by ₹</option><option value="decrease_amount">Decrease by ₹</option>
          <option value="set">Set price to ₹</option><option value="set_sale_percent_off">Set sale: % off</option><option value="clear_sale">Clear sale price</option>
        </select>
        {bulk.mode !== 'clear_sale' && <input className="a-input" style={{ width: 110 }} inputMode="decimal" placeholder="Value" value={bulk.value} onChange={(e) => setBulk({ ...bulk, value: e.target.value })} />}
        <select className="a-select" value={bulk.roundTo} onChange={(e) => setBulk({ ...bulk, roundTo: e.target.value })}><option value={0}>No rounding</option><option value={100}>Round to ₹1</option><option value={500}>Round to ₹5</option><option value={1000}>Round to ₹10</option></select>
        <button type="button" className="a-btn" disabled={!sel.size} onClick={applyBulk}>Apply to selected</button>
        <span className="sep" />
        <input className="a-input" type="search" placeholder="Filter" value={filter} onChange={(e) => setFilter(e.target.value)} />
      </div>
      <div className="a-card flush"><div className="a-table-wrap"><table className="a-table">
        <thead><tr><th><input type="checkbox" aria-label="Select all" checked={rows.length > 0 && rows.every((r) => sel.has(r.id))} onChange={(e) => setSel(e.target.checked ? new Set(rows.map((r) => r.id)) : new Set())} /></th><th>Product · variant</th><th>SKU</th><th className="num">Price (₹)</th><th className="num">Sale (₹)</th><th>Status</th><th /></tr></thead>
        <tbody>{rows.map((v) => {
          const e = edits[v.id] || {};
          const dirty = e.price !== undefined || e.sale !== undefined;
          return (
            <tr key={v.id}>
              <td><input type="checkbox" checked={sel.has(v.id)} onChange={() => toggle(v.id)} aria-label={`Select ${v.sku}`} /></td>
              <td><span className="strong">{v.product_name}</span> <span className="muted">· {v.name}</span><div className="muted" style={{ fontSize: '.72rem' }}>{v.category}</div></td>
              <td className="muted">{v.sku}</td>
              <td className="num"><input className="a-input" style={{ width: 90, textAlign: 'right' }} inputMode="decimal" value={e.price ?? paiseToRupees(v.price_paise)} onChange={(ev) => setEdits({ ...edits, [v.id]: { ...e, price: ev.target.value } })} /></td>
              <td className="num"><input className="a-input" style={{ width: 90, textAlign: 'right' }} inputMode="decimal" placeholder="—" value={e.sale ?? paiseToRupees(v.sale_price_paise)} onChange={(ev) => setEdits({ ...edits, [v.id]: { ...e, sale: ev.target.value } })} /></td>
              <td>{v.is_active ? <Status value="active" label="Active" /> : <Status value="draft" label="Inactive" />}</td>
              <td className="num">{dirty && <button type="button" className="a-btn sm" onClick={() => saveRow(v)}>Save</button>}</td>
            </tr>
          );
        })}</tbody>
      </table></div></div>
    </>
  );
}

/* ───────── Categories ───────── */

export function Categories() {
  const { toast, can } = useAdmin();
  const { data, reload } = useFetch('/api/admin/categories');
  const [edit, setEdit] = useState(null);
  const save = async () => {
    const body = { name: edit.name, slug: edit.slug || undefined, description: edit.description || null, sort_order: Number(edit.sort_order) || 0, is_active: !!edit.is_active, seo_title: edit.seo_title || null, seo_description: edit.seo_description || null };
    try { if (edit.id) await put(`/api/admin/categories/${edit.id}`, body); else await post('/api/admin/categories', body); setEdit(null); reload(); toast('Category saved.', 'success'); } catch (e) { toast(e.message, 'error'); }
  };
  return (
    <>
      <PageHead title="Categories">{can('catalog:write') && <button type="button" className="a-btn" onClick={() => setEdit({ name: '', slug: '', description: '', sort_order: (data?.categories.length || 0) + 1, is_active: true })}>New category</button>}</PageHead>
      <div className="a-card flush">{!data ? <Skel h={300} /> : (
        <table className="a-table"><thead><tr><th>Order</th><th>Category</th><th>Slug</th><th className="num">Products</th><th>Status</th><th /></tr></thead><tbody>
          {data.categories.map((c) => <tr key={c.id}><td className="muted">{c.sort_order}</td><td className="strong">{c.name}<div className="muted" style={{ fontSize: '.75rem', maxWidth: 420 }}>{c.description}</div></td><td className="muted">/category/{c.slug}</td><td className="num">{c.products}</td><td>{c.is_active ? <Status value="active" label="Active" /> : <Status value="draft" label="Hidden" />}</td>
            <td className="num"><button type="button" className="a-btn ghost sm" onClick={() => setEdit(c)}>Edit</button>{Number(c.products) === 0 && <button type="button" className="a-btn ghost sm" onClick={async () => { try { await del(`/api/admin/categories/${c.id}`); reload(); } catch (e) { toast(e.message, 'error'); } }}>Delete</button>}</td></tr>)}
        </tbody></table>
      )}</div>
      {edit && (
        <Dialog title={edit.id ? 'Edit category' : 'New category'} onClose={() => setEdit(null)} actions={<><button type="button" className="a-btn sec" onClick={() => setEdit(null)}>Cancel</button><button type="button" className="a-btn" onClick={save}>Save</button></>}>
          <div className="a-form">
            <Field label="Name"><input className="a-input" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
            <Field label="Slug"><input className="a-input" value={edit.slug || ''} onChange={(e) => setEdit({ ...edit, slug: e.target.value })} /></Field>
            <Field label="Description" full><textarea className="a-textarea" value={edit.description || ''} onChange={(e) => setEdit({ ...edit, description: e.target.value })} /></Field>
            <Field label="Sort order"><input className="a-input" inputMode="numeric" value={edit.sort_order} onChange={(e) => setEdit({ ...edit, sort_order: e.target.value })} /></Field>
            <label className="a-check"><input type="checkbox" checked={!!edit.is_active} onChange={(e) => setEdit({ ...edit, is_active: e.target.checked })} /> Visible in store</label>
            <Field label="SEO title" full><input className="a-input" value={edit.seo_title || ''} onChange={(e) => setEdit({ ...edit, seo_title: e.target.value })} /></Field>
            <Field label="Meta description" full><input className="a-input" value={edit.seo_description || ''} onChange={(e) => setEdit({ ...edit, seo_description: e.target.value })} /></Field>
          </div>
        </Dialog>
      )}
    </>
  );
}

/* ───────── Inventory ───────── */

export function Inventory() {
  const [q, setQ] = useQueryState();
  const { toast, can } = useAdmin();
  const filter = q.get('filter') || 'all';
  const search = q.get('q') || '';
  const { data, reload } = useFetch(`/api/admin/inventory${qs({ filter, q: search })}`);
  const moves = useFetch('/api/admin/inventory/movements');
  const [adj, setAdj] = useState(null);
  const [term, setTerm] = useState(search);
  const submit = async () => {
    try {
      const r = await post(`/api/admin/inventory/${adj.v.id}/adjust`, { mode: adj.mode, quantity: Number(adj.quantity), reason: adj.reason, note: adj.note || null });
      toast(`${adj.v.sku}: stock is now ${r.stock}.`, 'success'); setAdj(null); reload(); moves.reload();
    } catch (e) { toast(e.message, 'error'); }
  };
  return (
    <>
      <PageHead title="Inventory" sub="Every change is recorded as a stock movement with who, when and why.">
        {can('export') && <button type="button" className="a-btn sec" onClick={() => downloadCsv('/api/admin/inventory-export.csv')}>Export CSV</button>}
      </PageHead>
      <div className="filters-row">
        <form onSubmit={(e) => { e.preventDefault(); setQ({ q: term || null }); }}><input className="a-input" type="search" placeholder="Product, variant or SKU" value={term} onChange={(e) => setTerm(e.target.value)} /></form>
        <div className="seg">{[['all', 'All'], ['low', 'Low stock'], ['out', 'Out of stock']].map(([k, l]) => <button key={k} type="button" aria-pressed={filter === k} onClick={() => setQ({ filter: k === 'all' ? null : k })}>{l}</button>)}</div>
      </div>
      <div className="g-12">
        <div className="a-card flush c-8"><div className="a-table-wrap">{!data ? <Skel h={300} /> : (
          <table className="a-table"><thead><tr><th>Product · variant</th><th>SKU</th><th className="num">Stock</th><th className="num">Threshold</th><th>State</th><th>Last movement</th><th /></tr></thead><tbody>
            {data.variants.map((v) => {
              const state = v.stock <= 0 ? 'out' : v.stock <= v.low_stock_threshold ? 'low' : 'ok';
              return (
                <tr key={v.id} style={{ opacity: v.is_active ? 1 : 0.55 }}>
                  <td><Link className="strong" to={`/admin/products/${v.product_id}`}>{v.product}</Link> <span className="muted">· {v.variant}</span>{!v.is_active && <span className="muted"> (inactive)</span>}</td>
                  <td className="muted">{v.sku}</td><td className="num strong">{v.stock}</td><td className="num muted">{v.low_stock_threshold}</td>
                  <td><Status value={state} label={state === 'ok' ? 'Healthy' : state === 'low' ? 'Low' : 'Out'} /></td>
                  <td className="muted">{v.last_movement ? dateTime(v.last_movement) : '—'}</td>
                  <td className="num"><button type="button" className="a-btn sec sm" onClick={() => setAdj({ v, mode: 'add', quantity: '', reason: 'restock', note: '' })}>Adjust</button></td>
                </tr>
              );
            })}
          </tbody></table>
        )}</div></div>
        <div className="a-card c-4">
          <div className="a-card-head"><div><h3>Stock movement history</h3><div className="sub">Latest 50</div></div></div>
          <div className="feed">{moves.data?.movements.map((m) => (
            <div className="feed-item" key={m.id}>
              <span className={`feed-icon ${m.change_qty < 0 ? 'refund' : 'stock'}`}>{m.change_qty > 0 ? '+' : '−'}</span>
              <span>{m.product} · {m.variant}<div className="muted" style={{ fontSize: '.74rem' }}>{m.change_qty > 0 ? '+' : ''}{m.change_qty} → {m.stock_after} · {m.reason}{m.reference_id ? ` · ${m.reference_id}` : ''}{m.admin ? ` · ${m.admin}` : ''}</div></span>
              <span className="t">{dateTime(m.created_at)}</span>
            </div>
          ))}</div>
        </div>
      </div>
      {adj && (
        <Dialog title={`Adjust stock · ${adj.v.sku}`} onClose={() => setAdj(null)} actions={<><button type="button" className="a-btn sec" onClick={() => setAdj(null)}>Cancel</button><button type="button" className="a-btn" onClick={submit} disabled={adj.quantity === ''}>Save adjustment</button></>}>
          <p className="muted" style={{ margin: 0 }}>{adj.v.product} · {adj.v.variant} — currently <strong>{adj.v.stock}</strong> in stock.</p>
          <div className="a-form">
            <Field label="Action"><select className="a-select" value={adj.mode} onChange={(e) => setAdj({ ...adj, mode: e.target.value })}><option value="add">Add stock (receive)</option><option value="remove">Remove stock</option><option value="set">Set exact count (stock-take)</option></select></Field>
            <Field label="Quantity"><input className="a-input" inputMode="numeric" value={adj.quantity} onChange={(e) => setAdj({ ...adj, quantity: e.target.value.replace(/\D/g, '') })} /></Field>
            <Field label="Reason"><select className="a-select" value={adj.reason} onChange={(e) => setAdj({ ...adj, reason: e.target.value })}><option value="restock">Restock / purchase</option><option value="adjustment">Adjustment (damage, samples)</option><option value="correction">Correction (count error)</option><option value="return">Customer return (resaleable)</option></select></Field>
            <Field label="Note"><input className="a-input" value={adj.note} onChange={(e) => setAdj({ ...adj, note: e.target.value })} /></Field>
          </div>
        </Dialog>
      )}
    </>
  );
}
