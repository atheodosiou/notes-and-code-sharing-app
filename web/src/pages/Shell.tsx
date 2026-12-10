import { useParams } from 'react-router-dom';
import { EmptyDetail, ItemView } from '../components/ItemView';
import { ItemList } from '../components/ItemList';
import { Sidebar } from '../components/Sidebar';
import { OfflineBanner } from '../components/States';
import { useIsMobile } from '../lib/hooks';

/** Desktop: sidebar | list | item. Phone: the list, or the item full screen. */
export function Shell() {
  const { id } = useParams();
  const mobile = useIsMobile();

  if (mobile) {
    return (
      <div className="app app--mobile">
        <OfflineBanner />
        {id ? <ItemView key={id} id={id} mobile /> : <ItemList mobile />}
      </div>
    );
  }
  return (
    <div className="app">
      <Sidebar />
      <ItemList mobile={false} />
      <div className="detail-col">
        <OfflineBanner />
        {id ? <ItemView key={id} id={id} mobile={false} /> : <EmptyDetail />}
      </div>
    </div>
  );
}
