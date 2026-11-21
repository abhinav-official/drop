import { useSend } from '../../hooks/useSend';
import { useReceive } from '../../hooks/useReceive';
import { useTransfersCounter } from '../../hooks/useTransfersCounter';

export function useHome() {
  const counter = useTransfersCounter();
  const send = useSend(counter.refresh);
  const receive = useReceive();
  return { counter, send, receive };
}