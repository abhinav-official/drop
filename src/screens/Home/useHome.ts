import { useEffect, useRef } from 'react';
import { useSend } from '../../hooks/useSend';
import { useReceive } from '../../hooks/useReceive';
import { useTransfersCounter } from '../../hooks/useTransfersCounter';
import { parseShareCode } from '../../lib/share';

export function useHome() {
  const counter = useTransfersCounter();
  const send = useSend(counter.refresh);
  const receive = useReceive();
  const handled = useRef(false);

  useEffect(() => {
    if (handled.current) return;
    const code = parseShareCode(window.location.search);
    if (!code) return;
    handled.current = true;
    const url = new URL(window.location.href);
    url.searchParams.delete('c');
    window.history.replaceState({}, '', url.toString());
    receive.openWithCode(code);
  }, [receive]);

  return { counter, send, receive };
}