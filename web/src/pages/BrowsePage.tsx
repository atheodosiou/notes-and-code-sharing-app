import { useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { X } from 'lucide-react';
import { Sidebar } from '../components/Sidebar';
import { useIsMobile } from '../lib/hooks';

/** The sidebar as its own page on a phone. */
export function BrowsePage() {
  const mobile = useIsMobile();
  const navigate = useNavigate();
  useEffect(() => {
    if (!mobile) navigate('/', { replace: true });
  }, [mobile, navigate]);

  return (
    <div className="app app--mobile">
      <div className="m-bar">
        <h1 className="m-bar__title">Browse</h1>
        <Link to="/" className="icon-btn icon-btn--lg" aria-label="Close">
          <X size={20} strokeWidth={2.2} aria-hidden />
        </Link>
      </div>
      <Sidebar variant="page" />
    </div>
  );
}
