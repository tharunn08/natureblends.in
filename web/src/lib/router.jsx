/**
 * A ~60-line client router (history API). Keeps the bundle lean instead of pulling a routing library.
 * Routes are patterns like '/product/:slug'; the first match wins.
 */
import { createContext, useContext, useEffect, useState, useCallback, useMemo } from 'react';

const RouterCtx = createContext(null);

export function compile(pattern) {
  const keys = [];
  const re = new RegExp(`^${pattern.replace(/\/:([a-zA-Z]+)(\?)?/g, (_, k, opt) => { keys.push(k); return opt ? '(?:/([^/]+))?' : '/([^/]+)'; }).replace(/\*$/, '.*')}/?$`);
  return (path) => {
    const m = re.exec(path);
    if (!m) return null;
    return Object.fromEntries(keys.map((k, i) => [k, m[i + 1] ? decodeURIComponent(m[i + 1]) : undefined]));
  };
}

export function RouterProvider({ children }) {
  const [loc, setLoc] = useState(() => ({ path: window.location.pathname, search: window.location.search }));
  useEffect(() => {
    const on = () => setLoc({ path: window.location.pathname, search: window.location.search });
    window.addEventListener('popstate', on);
    return () => window.removeEventListener('popstate', on);
  }, []);
  const navigate = useCallback((to, { replace = false, scroll = true } = {}) => {
    if (to === window.location.pathname + window.location.search) return;
    window.history[replace ? 'replaceState' : 'pushState']({}, '', to);
    setLoc({ path: window.location.pathname, search: window.location.search });
    if (scroll) window.scrollTo({ top: 0, behavior: 'instant' });
  }, []);
  const value = useMemo(() => ({ ...loc, query: new URLSearchParams(loc.search), navigate }), [loc, navigate]);
  return <RouterCtx.Provider value={value}>{children}</RouterCtx.Provider>;
}

export const useRouter = () => useContext(RouterCtx);

/** Update query-string params without a scroll jump. */
export function useQueryState() {
  const { query, path, navigate } = useRouter();
  const set = useCallback((patch) => {
    const q = new URLSearchParams(window.location.search);
    for (const [k, v] of Object.entries(patch)) (v === undefined || v === null || v === '' ? q.delete(k) : q.set(k, v));
    const s = q.toString();
    navigate(`${path}${s ? `?${s}` : ''}`, { replace: true, scroll: false });
  }, [navigate, path]);
  return [query, set];
}

export function Link({ to, children, className, onClick, ...rest }) {
  const { navigate } = useRouter();
  return (
    <a
      href={to}
      className={className}
      onClick={(e) => {
        onClick?.(e);
        if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || rest.target) return;
        e.preventDefault();
        navigate(to);
      }}
      {...rest}
    >
      {children}
    </a>
  );
}

export function matchRoutes(routes, path) {
  for (const r of routes) {
    r.match ||= compile(r.path);
    const params = r.match(path);
    if (params) return { route: r, params };
  }
  return null;
}
