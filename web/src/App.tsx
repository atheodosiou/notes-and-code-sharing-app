import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom';
import { CommandPalette } from './components/CommandPalette';
import { useMe } from './lib/queries';
import { useSettingsSync } from './lib/settings';
import { ForgotPasswordPage, LoginPage, RegisterPage, ResetPasswordPage } from './pages/AuthPages';
import { SettingsPage } from './pages/SettingsPage';
import { BrowsePage } from './pages/BrowsePage';
import { EditorPage } from './pages/EditorPage';
import { NotFoundPage } from './pages/NotFoundPage';
import { QuickPastePage } from './pages/QuickPastePage';
import { SharedLinksPage } from './pages/SharedLinksPage';
import { SharePage } from './pages/SharePage';
import { Shell } from './pages/Shell';
import { TrashPage } from './pages/TrashPage';
import type { ApiError } from './lib/api';

// The live editor brings its own sizeable libraries: loaded only when used.
const LiveGuestPage = lazy(() => import('./pages/LiveGuestPage').then((m) => ({ default: m.LiveGuestPage })));
const LiveHostPage = lazy(() => import('./pages/LiveHostPage').then((m) => ({ default: m.LiveHostPage })));
const LiveListPage = lazy(() => import('./pages/LiveListPage').then((m) => ({ default: m.LiveListPage })));

const loading = <div className="page" aria-busy="true" />;

/** A fresh editor for every visit, so one item's text never carries into another. */
function Editor() {
  const { id } = useParams();
  const { key } = useLocation();
  return <EditorPage key={`${id ?? 'new'}:${key}`} />;
}

export function App() {
  const { pathname } = useLocation();
  // A shared link is for guests: nothing here may ask who they are.
  if (pathname.startsWith('/s/')) {
    return (
      <Routes>
        <Route path="/s/:token" element={<SharePage />} />
        <Route path="*" element={<SharePage />} />
      </Routes>
    );
  }
  if (pathname.startsWith('/live/')) {
    return (
      <Routes>
        <Route path="/live/:id" element={<Suspense fallback={loading}><LiveGuestPage /></Suspense>} />
        <Route path="*" element={<Suspense fallback={loading}><LiveGuestPage /></Suspense>} />
      </Routes>
    );
  }
  // The pages for people who are not signed in yet.
  if (['/login', '/register', '/forgot-password', '/reset-password'].includes(pathname)) {
    return (
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
      </Routes>
    );
  }
  return <PrivateApp />;
}

function PrivateApp() {
  const me = useMe();
  const { pathname } = useLocation();
  useSettingsSync();
  const status = (me.error as ApiError | null)?.status;

  if (status === 401) {
    const from = pathname + window.location.search;
    return <Navigate to={from === '/' ? '/login' : `/login?next=${encodeURIComponent(from)}`} replace />;
  }

  // Nothing of the app is drawn before we know who is looking.
  if (me.isPending) return loading;

  return (
    <>
      <Routes>
        <Route path="/" element={<Shell />} />
        <Route path="/i/:id" element={<Shell />} />
        <Route path="/i/:id/edit" element={<Editor />} />
        <Route path="/new" element={<Editor />} />
        <Route path="/paste" element={<QuickPastePage />} />
        <Route path="/shared" element={<SharedLinksPage />} />
        <Route path="/sessions" element={<Suspense fallback={loading}><LiveListPage /></Suspense>} />
        <Route path="/sessions/:id" element={<Suspense fallback={loading}><LiveHostPage /></Suspense>} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="/trash" element={<TrashPage />} />
        <Route path="/browse" element={<BrowsePage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
      <CommandPalette />
    </>
  );
}
