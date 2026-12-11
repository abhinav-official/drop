import { useCallback, useRef, useState } from 'react';
import {
  WAITING_WORDS,
  iceLeverFromUrl,
  plainDirectError,
  startDirectSend,
  type DirectHandle,
  type DirectPhase,
} from '../p2p/app-session';
import type { ResumeInfo } from '../p2p/transfer/sender';
import type { TransferStats } from '../p2p/transfer/stats';

export type DirectSendState =
  | { kind: 'idle' }
  | {
      kind: 'active';
      code: string;
      link: string;
      phase: DirectPhase;
      stats: TransferStats | null;
      resume: ResumeInfo | null;
      notice: string | null;
    }
  | {
      kind: 'done';
      code: string;
      link: string;
      stats: TransferStats | null;
      notice: string | null;
    }
  | { kind: 'error'; message: string; code?: string; link?: string };

export function useDirectSend() {
  const [state, setState] = useState<DirectSendState>({ kind: 'idle' });
  const handleRef = useRef<DirectHandle | null>(null);
  const runRef = useRef(0);

  const start = useCallback(async (file: File) => {
    const run = ++runRef.current;
    const alive = () => runRef.current === run;
    let code = '';
    let link = '';
    let notice: string | null = null;
    const patch = (next: Partial<Extract<DirectSendState, { kind: 'active' }>>) => {
      if (!alive()) return;
      setState((prev) =>
        prev.kind === 'active' ? { ...prev, ...next } : prev,
      );
    };
    try {
      const started = await startDirectSend(
        file,
        {
          onPhase: (phase) => patch({ phase }),
          onWaiting: () => {
            notice = WAITING_WORDS;
            patch({ notice });
          },
          onStats: (stats) => patch({ stats }),
          onResume: (resume) => patch({ resume }),
          onRestart: () => {
            notice =
              'The partial file failed its check, so it restarted clean.';
            patch({ notice });
          },
        },
        iceLeverFromUrl(),
      );
      code = started.code;
      link = started.link;
      handleRef.current = started.handle;
      if (alive()) {
        setState({
          kind: 'active',
          code,
          link,
          phase: 'waiting',
          stats: null,
          resume: null,
          notice,
        });
      }
      const result = await started.done;
      if (alive()) {
        setState({
          kind: 'done',
          code,
          link,
          stats: result.stats,
          notice,
        });
      }
    } catch (error) {
      if (!alive()) return;
      const plain = plainDirectError(error);
      if (plain.message === 'Cancelled.') {
        setState({ kind: 'idle' });
        return;
      }
      setState({
        kind: 'error',
        message: plain.message,
        code: code || undefined,
        link: link || undefined,
      });
    }
  }, []);

  const cancel = useCallback(() => {
    runRef.current += 1;
    handleRef.current?.cancel();
    handleRef.current = null;
    setState({ kind: 'idle' });
  }, []);

  const reset = useCallback(() => {
    runRef.current += 1;
    handleRef.current?.cancel();
    handleRef.current = null;
    setState({ kind: 'idle' });
  }, []);

  return { directSendState: state, startDirect: start, cancelDirect: cancel, resetDirect: reset };
}
