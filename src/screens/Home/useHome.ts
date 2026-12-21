import { useEffect, useRef, useState } from 'react';
import { useSend } from '../../hooks/useSend';
import { useReceive } from '../../hooks/useReceive';
import { useTransfersCounter } from '../../hooks/useTransfersCounter';
import { parseShareCode } from '../../lib/share';
import { useDirectSend } from '../../hooks/useDirectSend';
import { useDirectReceive } from '../../hooks/useDirectReceive';
import { parseShareLink } from '../../p2p/signaling/secret';
import {
  deriveTabLock,
  isTransferBusy,
  useBeforeUnload,
} from '../../hooks/useBeforeUnload';
import { useWakeLock } from '../../hooks/useWakeLock';
import type { HomePanel } from './components/PanelSwitch';

/**
 * First panel on mobile: Receive for a direct link or a ?c= code
 * link, Send otherwise. Desktop shows both panels regardless.
 */
function initialPanel(): HomePanel {
  try {
    if (parseShareLink(window.location.href)?.secret) return 'receive';
    if (parseShareCode(window.location.search)) return 'receive';
  } catch {
    /* No location to read; Send stands. */
  }
  return 'send';
}

export function useHome() {
  const counter = useTransfersCounter();
  const send = useSend(counter.refresh);
  const receive = useReceive();
  const directSend = useDirectSend();
  const directReceive = useDirectReceive();
  const handled = useRef(false);
  const [panel, setPanel] = useState<HomePanel>(initialPanel);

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

  // Tab-close guard and wake lock arm only in live states:
  // code upload, direct send, direct receive, code download.
  const busyInput = {
    sendKind: send.sendState.kind,
    directSendKind: directSend.directSendState.kind,
    directReceiveKind: directReceive.directReceiveState.kind,
    receiveDownloading: receive.downloading,
  };
  const busy = isTransferBusy(busyInput);
  useBeforeUnload(busy);
  useWakeLock(busy);

  const tabLock = deriveTabLock({
    ...busyInput,
    directSendPhase:
      directSend.directSendState.kind === 'active'
        ? directSend.directSendState.phase
        : null,
    directReceivePhase:
      directReceive.directReceiveState.kind === 'active'
        ? directReceive.directReceiveState.phase
        : null,
    directSendPercent:
      directSend.directSendState.kind === 'active'
        ? (directSend.directSendState.stats?.percent ?? null)
        : null,
    directReceivePercent:
      directReceive.directReceiveState.kind === 'active'
        ? (directReceive.directReceiveState.stats?.percent ?? null)
        : null,
    uploadPercent: send.progress,
    downloadPercent: receive.downloadProgress,
  });

  return {
    counter,
    send,
    receive,
    directSend,
    directReceive,
    panel,
    setPanel,
    busy,
    tabLock,
  };
}
