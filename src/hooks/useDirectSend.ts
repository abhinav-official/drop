import { useCallback, useRef, useState } from 'react';
import {
  plainDirectError,
  startDirectSend,
  type DirectHandle,
  type DirectPhase,
  type TransportPath,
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
      path: TransportPath | null;
      stats: TransferStats | null;
      resume: ResumeInfo | null;
      notice: string | null;
    }
  | {
      kind: 'done';
      code: string;
      link: string;
      path: TransportPath;
      stats: TransferStats | null;
      notice: string | null;
    }
  | { kind: 'error'; message: string; code?: string; link?: string };

/** Support lever: ?path=relay forces the sealed relay (VM proof). */
function forceRelayFromUrl(): boolean {
  try {
    return new URLSearchParams(window.location.search).get('path') === 'relay';
  } catch {
    return false;
  }
}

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
          onPath: (nextPath) => {
            if (nextPath === 'relay') {
              notice =
                'Direct connection failed, so the sealed relay carried the file.';
            }
            patch({ path: nextPath, notice });
          },
          onStats: (stats) => patch({ stats }),
          onResume: (resume) => patch({ resume }),
          onRestart: () => {
            notice =
              'The partial file failed its check, so it restarted clean.';
            patch({ notice });
          },
        },
        { forceRelay: forceRelayFromUrl() },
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
          path: null,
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
          path: result.path,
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
