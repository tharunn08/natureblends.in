import { StrictMode, Suspense, lazy, Component } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider, useRouter, matchRoutes } from './lib/router.jsx';
import { StoreProvider } from './store/StoreContext.jsx';
import { StoreLayout } from './components/Layout.jsx';
import Home from './pages/Home.jsx';
import './styles/store.css';

// Route-based code splitting: each page (and the whole admin app) is its own chunk.
const Shop = lazy(() => import('./pages/Shop.jsx'));
const Product = lazy(() => import('./pages/Product.jsx'));
const Checkout = lazy(() => import('./pages/Checkout.jsx'));
const CartPage = lazy(() => import('./pages/Checkout.jsx').then((m) => ({ default: m.CartPage })));
const OrderConfirmation = lazy(() => import('./pages/Order.jsx'));
const TrackOrder = lazy(() => import('./pages/Order.jsx').then((m) => ({ default: m.TrackOrder })));
const Account = lazy(() => import('./pages/Account.jsx'));
const Login = lazy(() => import('./pages/Account.jsx').then((m) => ({ default: m.Login })));
const Register = lazy(() => import('./pages/Account.jsx').then((m) => ({ default: m.Register })));
const ForgotPassword = lazy(() => import('./pages/Account.jsx').then((m) => ({ default: m.ForgotPassword })));
const ResetPassword = lazy(() => import('./pages/Account.jsx').then((m) => ({ default: m.ResetPassword })));
const Wishlist = lazy(() => import('./pages/Account.jsx').then((m) => ({ default: m.Wishlist })));
const About = lazy(() => import('./pages/Content.jsx').then((m) => ({ default: m.About })));
const Contact = lazy(() => import('./pages/Content.jsx').then((m) => ({ default: m.Contact })));
const Faq = lazy(() => import('./pages/Content.jsx').then((m) => ({ default: m.Faq })));
const Policy = lazy(() => import('./pages/Content.jsx').then((m) => ({ default: m.Policy })));
const NotFound = lazy(() => import('./pages/Content.jsx').then((m) => ({ default: m.NotFound })));
const AdminApp = lazy(() => import('./admin/AdminApp.jsx'));

const ROUTES = [
  { path: '/', C: Home },
  { path: '/shop', C: Shop, mode: 'shop' },
  { path: '/search', C: Shop, mode: 'search' },
  { path: '/category/:slug', C: Shop, mode: 'category' },
  { path: '/product/:slug', C: Product },
  { path: '/cart', C: CartPage },
  { path: '/checkout', C: Checkout },
  { path: '/order/:number', C: OrderConfirmation },
  { path: '/track-order', C: TrackOrder },
  { path: '/account/login', C: Login },
  { path: '/login', C: Login },
  { path: '/account/register', C: Register },
  { path: '/account/forgot', C: ForgotPassword },
  { path: '/account/reset', C: ResetPassword },
  { path: '/account/orders/:number', C: Account, tab: 'orders' },
  { path: '/account/:tab?', C: Account },
  { path: '/wishlist', C: Wishlist },
  { path: '/about', C: About },
  { path: '/contact', C: Contact },
  { path: '/faq', C: Faq },
  { path: '/policies/:kind', C: Policy },
  { path: '*', C: NotFound },
];

class ErrorBoundary extends Component {
  constructor(props) { super(props); this.state = { error: null }; }
  static getDerivedStateFromError(error) { return { error }; }
  componentDidUpdate(prev) { if (prev.resetKey !== this.props.resetKey && this.state.error) this.setState({ error: null }); }
  render() {
    if (this.state.error) {
      return (
        <div className="empty" style={{ minHeight: '50vh' }}>
          <h2>Something went wrong</h2>
          <p className="muted">Please refresh the page. If this keeps happening, contact us.</p>
          <button type="button" className="btn secondary" onClick={() => window.location.reload()}>Refresh</button>
        </div>
      );
    }
    return this.props.children;
  }
}

function Routes() {
  const { path } = useRouter();
  if (path === '/admin' || path.startsWith('/admin/')) {
    return <ErrorBoundary resetKey={path}><Suspense fallback={<div className="admin-boot" />}><AdminApp /></Suspense></ErrorBoundary>;
  }
  const { route, params } = matchRoutes(ROUTES, path);
  const Page = route.C;
  return (
    <StoreProvider>
      <StoreLayout>
        <ErrorBoundary resetKey={path}>
          <Suspense fallback={<div className="shell section"><div className="skeleton" style={{ height: 360 }} /></div>}>
            <Page params={{ ...params, ...(route.tab ? { tab: route.tab } : {}) }} mode={route.mode} key={route.mode === 'category' ? undefined : route.path} />
          </Suspense>
        </ErrorBoundary>
      </StoreLayout>
    </StoreProvider>
  );
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <RouterProvider>
      <Routes />
    </RouterProvider>
  </StrictMode>,
);
