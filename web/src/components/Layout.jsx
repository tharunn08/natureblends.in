import { useState, useEffect } from 'react';
import { Link, useRouter } from '../lib/router.jsx';
import { useStore } from '../store/StoreContext.jsx';
import { money, imageUrl } from '../lib/format.js';
import { Qty } from './ui.jsx';
import { SearchIcon, BagIcon, UserIcon, HeartIcon, MenuIcon, CloseIcon, WhatsAppIcon } from './Icons.jsx';

const NAV = [
  { to: '/shop', label: 'Shop all' },
  { to: '/category/sacred-dhoop', label: 'Sacred Dhoop' },
  { to: '/category/dhoop-cups', label: 'Dhoop Cups' },
  { to: '/category/hanging-car-diffusers', label: 'Car Fragrance' },
  { to: '/about', label: 'Our Story' },
];

function AnnouncementBar() {
  const { settings } = useStore();
  const a = settings?.announcement;
  if (!a?.enabled || !a.text) return null;
  return <div className="announce">{a.link ? <Link to={a.link}>{a.text}</Link> : a.text}</div>;
}

function Header() {
  const { cart, customer, setCartOpen } = useStore();
  const { path, navigate } = useRouter();
  const [menu, setMenu] = useState(false);
  const [search, setSearch] = useState(false);
  const [q, setQ] = useState('');
  useEffect(() => { setMenu(false); setSearch(false); }, [path]);
  useEffect(() => {
    document.body.style.overflow = menu ? 'hidden' : '';
    return () => { document.body.style.overflow = ''; };
  }, [menu]);
  return (
    <header className="site-header">
      <div className="shell header-inner">
        <div style={{ display: 'flex', alignItems: 'center', gap: 24 }}>
          <button type="button" className="icon-btn menu-toggle" aria-label="Open menu" onClick={() => setMenu(true)}><MenuIcon /></button>
          <nav className="main-nav" aria-label="Main">
            {NAV.slice(0, 3).map((n) => <Link key={n.to} to={n.to} aria-current={path === n.to ? 'page' : undefined}>{n.label}</Link>)}
          </nav>
        </div>
        <Link to="/" className="brand-link" aria-label="Nature Blends home">
          <img className="mono" src="/brand/monogram.webp" alt="" width="53" height="44" />
          <img className="word" src="/brand/wordmark.webp" alt="Nature Blends" width="157" height="30" />
        </Link>
        <div className="header-actions">
          <nav className="main-nav" aria-label="Secondary" style={{ marginRight: 16 }}>
            {NAV.slice(3).map((n) => <Link key={n.to} to={n.to} aria-current={path === n.to ? 'page' : undefined}>{n.label}</Link>)}
          </nav>
          <button type="button" className="icon-btn" aria-label="Search" aria-expanded={search} onClick={() => setSearch((s) => !s)}><SearchIcon /></button>
          <Link to={customer ? '/account' : '/account/login'} className="icon-btn" aria-label={customer ? 'Your account' : 'Sign in'}><UserIcon /></Link>
          <Link to="/wishlist" className="icon-btn" aria-label="Wishlist"><HeartIcon /></Link>
          <button type="button" className="icon-btn" aria-label={`Cart, ${cart?.itemCount || 0} items`} onClick={() => setCartOpen(true)}>
            <BagIcon />
            {cart?.itemCount > 0 && <span className="count-dot">{cart.itemCount}</span>}
          </button>
        </div>
      </div>
      {search && (
        <div className="search-bar">
          <form className="shell" role="search" onSubmit={(e) => { e.preventDefault(); if (q.trim()) navigate(`/search?q=${encodeURIComponent(q.trim())}`); }}>
            <input autoFocus type="search" placeholder="Search dhoop, cups, scents…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search products" />
            <button className="btn" type="submit">Search</button>
          </form>
        </div>
      )}
      {menu && (
        <div className="mobile-nav" role="dialog" aria-modal="true" aria-label="Menu">
          <div className="panel">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <img src="/brand/wordmark.webp" alt="Nature Blends" style={{ height: 26 }} />
              <button type="button" className="icon-btn" aria-label="Close menu" onClick={() => setMenu(false)}><CloseIcon /></button>
            </div>
            {[...NAV, { to: '/category/gomaya-dhoop-batti', label: 'Gomaya Dhoop Batti' }, { to: '/category/japa-mala', label: 'Japa Mala' }, { to: '/category/car-perfume-spray-cards', label: 'Spray & Cards' }, { to: '/track-order', label: 'Track order' }, { to: '/contact', label: 'Contact' }]
              .map((n) => <Link key={n.to} className="nav-item" to={n.to}>{n.label}</Link>)}
            <Link className="btn secondary" style={{ marginTop: 20 }} to={customer ? '/account' : '/account/login'}>{customer ? 'My account' : 'Sign in'}</Link>
          </div>
          <div className="scrim" onClick={() => setMenu(false)} />
        </div>
      )}
    </header>
  );
}

export function FreeShippingMeter({ cart }) {
  const free = cart?.shippingMethods?.[0]?.freeAbove;
  if (!free || !cart?.items?.length) return null;
  const after = cart.subtotal - cart.discount;
  const left = free - after;
  return (
    <div className="free-ship">
      {left > 0 ? <>Add <strong>{money(left)}</strong> more for free standard delivery.</> : <>You have unlocked <strong>free standard delivery</strong>.</>}
      <div className="bar"><span style={{ width: `${Math.min(100, (after / free) * 100)}%` }} /></div>
    </div>
  );
}

function CartDrawer() {
  const { cart, cartOpen, setCartOpen, updateQty, removeItem, toast } = useStore();
  const { navigate } = useRouter();
  useEffect(() => {
    if (!cartOpen) return undefined;
    const onKey = (e) => e.key === 'Escape' && setCartOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [cartOpen, setCartOpen]);
  if (!cartOpen) return null;
  const go = (to) => { setCartOpen(false); navigate(to); };
  const safe = (fn) => async (...a) => { try { await fn(...a); } catch (e) { toast(e.message, 'error'); } };
  return (
    <div className="drawer" role="dialog" aria-modal="true" aria-label="Your cart">
      <div className="scrim" onClick={() => setCartOpen(false)} />
      <div className="panel">
        <header>
          <h3>Your cart {cart?.itemCount ? <span className="muted small">({cart.itemCount})</span> : null}</h3>
          <button type="button" className="icon-btn" aria-label="Close cart" onClick={() => setCartOpen(false)}><CloseIcon /></button>
        </header>
        {!cart?.items?.length ? (
          <div className="empty" style={{ flex: 1 }}>
            <img src="/brand/monogram.webp" alt="" />
            <h2>Your cart is empty</h2>
            <button type="button" className="btn" onClick={() => go('/shop')}>Explore the collection</button>
          </div>
        ) : (
          <>
            <div className="items">
              {cart.items.map((it) => (
                <div className="line-item" key={it.variantId}>
                  <img src={imageUrl(it.image, 'sq300')} alt="" width="84" height="84" />
                  <div>
                    <h4><a href={`/product/${it.slug}`} onClick={(e) => { e.preventDefault(); go(`/product/${it.slug}`); }}>{it.name}</a></h4>
                    <div className="variant">{it.variantName}</div>
                    <div className="controls">
                      <Qty value={it.quantity} max={Math.max(1, Math.min(20, it.stock))} onChange={safe((q) => updateQty(it.variantId, q))} />
                      <button type="button" className="remove" onClick={safe(() => removeItem(it.variantId))}>Remove</button>
                    </div>
                    {!it.available && <div className="issue">No longer available</div>}
                    {it.available && it.stock < it.quantity && <div className="issue">Only {it.stock} left</div>}
                  </div>
                  <strong>{money(it.lineSubtotal)}</strong>
                </div>
              ))}
            </div>
            <footer>
              <FreeShippingMeter cart={cart} />
              <div className="totals">
                <div className="row"><span>Subtotal</span><span>{money(cart.subtotal)}</span></div>
                {cart.discount > 0 && <div className="row"><span>Discount ({cart.coupon?.code})</span><span>−{money(cart.discount)}</span></div>}
                <span className="note">Prices include GST. Shipping calculated at checkout.</span>
              </div>
              <button type="button" className="btn block" disabled={!cart.canCheckout} onClick={() => go('/checkout')}>Checkout · {money(cart.subtotal - cart.discount)}</button>
              <button type="button" className="btn ghost block" onClick={() => go('/cart')}>View cart</button>
            </footer>
          </>
        )}
      </div>
    </div>
  );
}

function Footer() {
  const { settings } = useStore();
  const contact = settings?.contact || {};
  const social = settings?.social || {};
  return (
    <footer className="site-footer">
      <div className="shell">
        <div className="footer-grid">
          <div>
            <img src="/brand/logo-full-white.webp" alt="Nature Blends" style={{ height: 96, width: 'auto', marginBottom: 18 }} />
            <p style={{ maxWidth: '34ch', color: '#cfc2ac' }}>{settings?.footer?.blurb}</p>
            <p className="serif-italic" style={{ fontSize: '1.3rem', color: '#f3ead9' }}>Rooted in nature, blended with care.</p>
          </div>
          <div>
            <h4>Shop</h4>
            <ul>
              <li><Link to="/category/sacred-dhoop">Sacred Dhoop</Link></li>
              <li><Link to="/category/gomaya-dhoop-batti">Gomaya Dhoop Batti</Link></li>
              <li><Link to="/category/dhoop-cups">Dhoop Cups</Link></li>
              <li><Link to="/category/japa-mala">Japa Mala</Link></li>
              <li><Link to="/category/hanging-car-diffusers">Hanging Car Diffusers</Link></li>
              <li><Link to="/category/car-perfume-spray-cards">Spray &amp; Fragrance Cards</Link></li>
            </ul>
          </div>
          <div>
            <h4>Help</h4>
            <ul>
              <li><Link to="/track-order">Track your order</Link></li>
              <li><Link to="/faq">FAQ</Link></li>
              <li><Link to="/policies/shipping">Shipping policy</Link></li>
              <li><Link to="/policies/returns">Returns &amp; refunds</Link></li>
              <li><Link to="/policies/privacy">Privacy policy</Link></li>
              <li><Link to="/policies/terms">Terms &amp; conditions</Link></li>
            </ul>
          </div>
          <div>
            <h4>Contact</h4>
            <ul>
              {contact.phone && <li><a href={`tel:${contact.phone.replace(/\s/g, '')}`}>{contact.phone}</a></li>}
              {contact.email && <li><a href={`mailto:${contact.email}`}>{contact.email}</a></li>}
              <li><Link to="/contact">Write to us</Link></li>
              {social.instagram && <li><a href={social.instagram} rel="noopener noreferrer" target="_blank">Instagram</a></li>}
              {social.facebook && <li><a href={social.facebook} rel="noopener noreferrer" target="_blank">Facebook</a></li>}
              {social.youtube && <li><a href={social.youtube} rel="noopener noreferrer" target="_blank">YouTube</a></li>}
            </ul>
          </div>
        </div>
        <p className="footer-legal">Marketed by {settings?.about?.marketed_by || 'Nature Blends LLP'}.</p>
        <div className="footer-bottom">
          <span>© {new Date().getFullYear()} Nature Blends LLP. All rights reserved.</span>
          <span>Prices in INR, inclusive of GST.</span>
        </div>
      </div>
    </footer>
  );
}

function Toasts() {
  const { toasts } = useStore();
  return (
    <div className="toasts" aria-live="polite">
      {toasts.map((t) => <div key={t.id} className={`toast ${t.kind}`}>{t.message}</div>)}
    </div>
  );
}

export function StoreLayout({ children }) {
  const { settings } = useStore();
  const wa = settings?.contact?.whatsapp || settings?.store?.whatsapp;
  return (
    <>
      <a href="#main" className="skip-link">Skip to content</a>
      <AnnouncementBar />
      <Header />
      <main id="main">{children}</main>
      <Footer />
      <CartDrawer />
      <Toasts />
      {wa && (
        <a className="whatsapp-fab" href={`https://wa.me/${wa}?text=${encodeURIComponent('Hi Nature Blends, I have a question.')}`} target="_blank" rel="noopener noreferrer" aria-label="Chat with us on WhatsApp">
          <WhatsAppIcon />
        </a>
      )}
    </>
  );
}
