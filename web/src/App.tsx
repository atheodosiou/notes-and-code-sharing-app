import { Route, Routes } from 'react-router-dom';
import { useMe } from './lib/queries';
import { BrowsePage } from './pages/BrowsePage';
import { EditorPage } from './pages/EditorPage';
import { NotFoundPage } from './pages/NotFoundPage';
import { QuickPastePage } from './pages/QuickPastePage';
import { Shell } from './pages/Shell';
import { TrashPage } from './pages/TrashPage';
import type { ApiError } from './lib/api';

export function App() {
  const me = useMe();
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
    <Routes>
      <Route path="/" element={<Shell />} />
      <Route path="/i/:id" element={<Shell />} />
      <Route path="/i/:id/edit" element={<EditorPage />} />
      <Route path="/new" element={<EditorPage />} />
      <Route path="/paste" element={<QuickPastePage />} />
      <Route path="/trash" element={<TrashPage />} />
      <Route path="/browse" element={<BrowsePage />} />
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}
