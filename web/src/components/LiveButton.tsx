import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import * as Menu from '@radix-ui/react-dropdown-menu';
import { Radio } from 'lucide-react';
import type { Item } from '@notes/shared';
import { api } from '../lib/api';
import { langLabel } from '../lib/codemirror';
import { useToast } from './Toaster';

/** Starts a live session from this item. A snippet with several blocks asks which. */
export function LiveButton({ item, mobile }: { item: Item; mobile: boolean }) {
  const navigate = useNavigate();
  const toast = useToast();
  const [busy, setBusy] = useState(false);

  const start = async (blockId?: string) => {
    setBusy(true);
    try {
      const s = await api.startLive({ itemId: item.id, blockId });
      navigate(`/sessions/${s.id}`);
    } catch (e) {
      toast((e as Error).message, { icon: 'none' });
      setBusy(false);
    }
  };

  const choose = item.blocks.length > 1;
  const button = (
    <button className={mobile ? 'icon-btn icon-btn--box' : 'btn'} aria-label={mobile ? 'Start live session' : undefined} disabled={busy} onClick={choose ? undefined : () => start()}>
      <Radio size={mobile ? 16 : 15} aria-hidden />
      {!mobile && 'Live'}
    </button>
  );
  if (!choose) return button;

  return (
    <Menu.Root>
      <Menu.Trigger asChild>{button}</Menu.Trigger>
      <Menu.Portal>
        <Menu.Content className="menu" sideOffset={6} align="end">
          {item.blocks.map((b, i) => (
            <Menu.Item key={b.id} className="menu__item" onSelect={() => start(b.id)}>
              {b.filename || `Block ${i + 1} · ${langLabel(b.language)}`}
            </Menu.Item>
          ))}
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}
