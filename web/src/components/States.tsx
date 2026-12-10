import { usePrefs } from '../lib/prefs';
import { Link } from 'react-router-dom';
import { CloudOff } from 'lucide-react';
import { useOnline } from '../lib/hooks';

export function NotFoundCard({ inTrash = false }: { inTrash?: boolean }) {
  const prefs = usePrefs();
  return (
    <div className="empty empty--404">
      <span className="big-404" aria-hidden>
        404
      </span>
      <h2>{inTrash ? 'This item is in Trash' : 'This item isn’t here'}</h2>
      <p>{inTrash ? 'Restore it from Trash to see it again.' : `It was deleted for good or the address is wrong. Deleted items stay in Trash for ${prefs.trashDays} days.`}</p>
      <div className="row-actions">
        <Link to="/" className="btn btn--primary">
          All items
        </Link>
        <Link to="/trash" className="btn">
          Open Trash
        </Link>
      </div>
    </div>
  );
}

export function OfflineBanner() {
  const online = useOnline();
  if (online) return null;
  return (
    <div className="banner banner--warn" role="status">
      <CloudOff size={18} aria-hidden />
      <span>You’re offline. Reading works for what is already loaded; saving waits until you’re back.</span>
    </div>
  );
}
