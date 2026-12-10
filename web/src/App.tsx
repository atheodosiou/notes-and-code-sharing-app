import { lazy, Suspense } from 'react';
import { Route, Routes, useLocation, useParams } from 'react-router-dom';
import { CommandPalette } from './components/CommandPalette';
import { useMe } from './lib/queries';
import { useSettingsSync } from './lib/settings';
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
  return <PrivateApp />;
}

function PrivateApp() {
  const me = useMe();
  useSettingsSync();
  const status = (me.error as ApiError | null)?.status;

  if (status === 401 || status === 403) {
    return (
      <div className="page page--center">
        <div className="empty">
          <h2>{status === 403 ? 'This account is not allowed here' : 'Please sign in'}</h2>
          <p>{status === 403 ? 'Sign in with the account that owns these notes.' : 'Your session ended. Reload the page to sign in again.'}</p>
          <button className="btn btn--primary" onClick={() => window.location.reload()}>
            Reload
          </button>
        </div>
      </div>
    );
  }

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
