import { createContext, useContext, useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { get, post, patch, del } from '../lib/api.js';

/**
 * Global storefront state. The cart lives on the server (MySQL) — this is only a view of the
 * latest server quote; nothing price-related is computed or stored in the browser.
 */
const Ctx = createContext(null);

export function StoreProvider({ children }) {
  const [settings, setSettings] = useState(null);
  const [cart, setCart] = useState(null);
  const [customer, setCustomer] = useState(undefined);
  const [wishlist, setWishlist] = useState(new Set());
  const [toasts, setToasts] = useState([]);
  const [cartOpen, setCartOpen] = useState(false);
  const toastId = useRef(0);

  const toast = useCallback((message, kind = 'info') => {
    const id = ++toastId.current;
    setToasts((t) => [...t, { id, message, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4200);
  }, []);

  const refreshCart = useCallback(async () => {
    const { cart: c } = await get('/api/cart');
    setCart(c);
    return c;
  }, []);

  const refreshWishlist = useCallback(async () => {
    try { setWishlist(new Set((await get('/api/account/wishlist')).productIds)); } catch { setWishlist(new Set()); }
  }, []);

  useEffect(() => {
    get('/api/settings/public').then(setSettings).catch(() => setSettings({ error: true }));
    refreshCart().catch(() => setCart(null));
    get('/api/auth/me').then((r) => {
      setCustomer(r.customer);
      if (r.customer) refreshWishlist();
    }).catch(() => setCustomer(null));
  }, [refreshCart, refreshWishlist]);

  const addToCart = useCallback(async (variantId, quantity = 1, { open = true } = {}) => {
    const { cart: c } = await post('/api/cart/items', { variantId, quantity });
    setCart(c);
    if (open) setCartOpen(true);
    return c;
  }, []);
  const updateQty = useCallback(async (variantId, quantity) => setCart((await patch(`/api/cart/items/${variantId}`, { quantity })).cart), []);
  const removeItem = useCallback(async (variantId) => setCart((await del(`/api/cart/items/${variantId}`)).cart), []);
  const applyCoupon = useCallback(async (code) => setCart((await post('/api/cart/coupon', { code })).cart), []);
  const removeCoupon = useCallback(async () => setCart((await del('/api/cart/coupon')).cart), []);

  const toggleWishlist = useCallback(async (productId) => {
    if (!customer) return false;
    const has = wishlist.has(productId);
    if (has) await del(`/api/account/wishlist/${productId}`); else await post('/api/account/wishlist', { productId });
    setWishlist((w) => { const n = new Set(w); if (has) n.delete(productId); else n.add(productId); return n; });
    return true;
  }, [customer, wishlist]);

  const signIn = useCallback(async (c) => { setCustomer(c); await Promise.all([refreshCart(), refreshWishlist()]); }, [refreshCart, refreshWishlist]);
  const signOut = useCallback(async () => {
    await post('/api/auth/logout');
    setCustomer(null);
    setWishlist(new Set());
    await refreshCart();
  }, [refreshCart]);

  const value = useMemo(() => ({
    settings, cart, customer, wishlist, toasts, cartOpen, setCartOpen,
    toast, refreshCart, addToCart, updateQty, removeItem, applyCoupon, removeCoupon, toggleWishlist, signIn, signOut,
  }), [settings, cart, customer, wishlist, toasts, cartOpen, toast, refreshCart, addToCart, updateQty, removeItem, applyCoupon, removeCoupon, toggleWishlist, signIn, signOut]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useStore = () => useContext(Ctx);

/** Data-fetching hook with loading/error state and abort on unmount/deps change. */
export function useFetch(url, deps = []) {
  const [state, setState] = useState({ data: null, error: null, loading: true });
  const [nonce, setNonce] = useState(0);
  useEffect(() => {
    if (!url) { setState({ data: null, error: null, loading: false }); return undefined; }
    const ctrl = new AbortController();
    setState((s) => ({ ...s, loading: true, error: null }));
    get(url, { signal: ctrl.signal })
      .then((data) => setState({ data, error: null, loading: false }))
      .catch((error) => { if (error.name !== 'AbortError') setState({ data: null, error, loading: false }); });
    return () => ctrl.abort();
  }, [url, nonce, ...deps]);
  return { ...state, reload: () => setNonce((n) => n + 1) };
}

/** Client-side <title>/description updates after navigation (the server renders the first load). */
export function usePageMeta(title, description) {
  useEffect(() => {
    if (title) document.title = title.includes('Nature Blends') ? title : `${title} | Nature Blends`;
    if (description) {
      let m = document.querySelector('meta[name="description"]');
      if (!m) { m = document.createElement('meta'); m.name = 'description'; document.head.appendChild(m); }
      m.content = description;
    }
  }, [title, description]);
}

/** Recently viewed products — UI preference only (non-authoritative, product ids only). */
export function rememberViewed(id) {
  try {
    const list = JSON.parse(localStorage.getItem('nb_recent') || '[]').filter((x) => x !== id);
    localStorage.setItem('nb_recent', JSON.stringify([id, ...list].slice(0, 8)));
  } catch { /* storage unavailable */ }
}
export function recentlyViewed() {
  try { return JSON.parse(localStorage.getItem('nb_recent') || '[]'); } catch { return []; }
}
