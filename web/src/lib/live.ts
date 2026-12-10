import { useEffect, useRef, useState } from 'react';
import { HocuspocusProvider } from '@hocuspocus/provider';
import * as Y from 'yjs';
import { LIVE_TEXT, LIVE_WS_PATH, type LiveMessage } from '@notes/shared';

export const inviteUrl = (id: string) => `${window.location.origin}/live/${id}`;

export interface Peer {
  clientId: number;
  name: string;
  color: string;
}

export interface LiveDoc {
  text: Y.Text;
  awareness: NonNullable<HocuspocusProvider['awareness']>;
  synced: boolean;
  peers: Peer[];
}

/**
 * One connection to a session. `getToken` is asked again on every (re)connect,
 * because a host ticket works only once.
 */
export function useLiveDoc(sessionId: string, getToken: () => Promise<string>, onMessage?: (m: LiveMessage) => void): LiveDoc | null {
  const [state, setState] = useState<LiveDoc | null>(null);
  const token = useRef(getToken);
  token.current = getToken;
  const message = useRef(onMessage);
  message.current = onMessage;

  useEffect(() => {
    const doc = new Y.Doc();
    const url = `${window.location.protocol === 'https:' ? 'wss' : 'ws'}://${window.location.host}${LIVE_WS_PATH}`;
    const provider = new HocuspocusProvider({
      url,
      name: sessionId,
      document: doc,
      token: () => token.current().catch(() => ''),
      onStatus: ({ status }) => {
        if (status !== 'connected') setState((s) => s && { ...s, synced: false });
      },
      onSynced: () => setState((s) => s && { ...s, synced: true }),
      onClose: () => setState((s) => s && { ...s, synced: false }),
      onStateless: ({ payload }) => message.current?.(JSON.parse(payload) as LiveMessage),
      onAwarenessChange: ({ states }) => {
        const peers = states.flatMap((s) => {
          const user = (s as { user?: { name: string; color: string } }).user;
          return user && s.clientId !== doc.clientID ? [{ clientId: s.clientId, name: user.name, color: user.color }] : [];
        });
        setState((cur) => cur && { ...cur, peers });
      },
    });
    // The server replaces this with the real name and colour.
    provider.awareness!.setLocalStateField('user', { name: '…' });
    setState({ text: doc.getText(LIVE_TEXT), awareness: provider.awareness!, synced: provider.isSynced, peers: [] });
    return () => {
      provider.destroy();
      doc.destroy();
      setState(null);
    };
  }, [sessionId]);

  return state;
}
