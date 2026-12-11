import { useEffect, useRef } from 'react';
import { useSend } from '../../hooks/useSend';
import { useReceive } from '../../hooks/useReceive';
import { useTransfersCounter } from '../../hooks/useTransfersCounter';
import { parseShareCode } from '../../lib/share';
import { useDirectSend } from '../../hooks/useDirectSend';
import { useDirectReceive } from '../../hooks/useDirectReceive';
import { parseShareLink } from '../../p2p/signaling/secret';

export function useHome() {
  const counter = useTransfersCounter();
  const send = useSend(counter.refresh);
  const receive = useReceive();
  const directSend = useDirectSend();
  const directReceive = useDirectReceive();
  const handled = useRef(false);

  useEffect(() => {
    if (handled.current) return;
    // A direct link (/r/CODE#secret) owns the receive panel; the
    // typed-code road stands down for it.
    const direct = parseShareLink(window.location.href);
    if (direct?.secret) {
      handled.current = true;
      return;
    }
    const code = parseShareCode(window.location.search);
    if (!code) return;
    handled.current = true;
    const url = new URL(window.location.href);
    url.searchParams.delete('c');
    window.history.replaceState({}, '', url.toString());
    receive.openWithCode(code);
  }, [receive]);

  return { counter, send, receive, directSend, directReceive };
}