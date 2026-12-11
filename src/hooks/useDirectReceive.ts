import { useCallback, useEffect, useRef, useState } from 'react';
import {
  peekResume,
  plainDirectError,
  startDirectReceive,
  type DirectHandle,
  type DirectPhase,
  type TransportPath,
} from '../p2p/app-session';
import { parseShareLink } from '../p2p/signaling/secret';
import type { ResumeInfo } from '../p2p/transfer/sender';
import type { ReceivedFile } from '../p2p/transfer/receiver';
import type { SinkKind } from '../p2p/transfer/sink';
import type { TransferStats } from '../p2p/transfer/stats';

export type DirectReceiveState =
  | { kind: 'none' }
  | {
      kind: 'ready';
      code: string;
      partialBytes: number;
      partialNames: string[];
    }
  | {
      kind: 'active';
      code: string;
      phase: DirectPhase;
      path: TransportPath | null;
      stats: TransferStats | null;
      resume: ResumeInfo | null;
      notice: string | null;
      fileName: string | null;
      fileSize: number | null;
    }
  | {
      kind: 'done';
      code: string;
      path: TransportPath;
      stats: TransferStats | null;
      notice: string | null;
      files: ReceivedFile[];
      sinkKind: SinkKind | null;
    }
  | { kind: 'error'; code: string; message: string };

function urlLevers(): { forceRelay: boolean; sinkRoute: 'opfs' | 'memory' | null } {
  try {
    const params = new URLSearchParams(window.location.search);
    const sink = params.get('sink');
    return {
      forceRelay: params.get('path') === 'relay',
      sinkRoute: sink === 'opfs' || sink === 'memory' ? sink : null,
    };
  } catch {
    return { forceRelay: false, sinkRoute: null };
  }
}

/**
 * Direct receive from a /r/CODE#secret link. The fragment holds the
 * secret; it stands in the address bar only, never sent anywhere.
 * A link with no secret is not a direct link: typed-code mode owns it.
 */
export function useDirectReceive() {
  const [state, setState] = useState<DirectReceiveState>({ kind: 'none' });
  const targetRef = useRef<{ code: string; secret: Uint8Array } | null>(null);
  const handleRef = useRef<DirectHandle | null>(null);
  const runRef = useRef(0);

  useEffect(() => {
    const target = parseShareLink(window.location.href);
    if (!target || !target.secret) return;
    targetRef.current = { code: target.code, secret: target.secret };
    let alive = true;
    void peekResume(target.code).then((partial) => {
      if (!alive) return;
      setState({
        kind: 'ready',
        code: target.code,
        partialBytes: partial?.haveBytes ?? 0,
        partialNames: partial?.fileNames ?? [],
      });
    });
    return () => {
      alive = false;
    };
  }, []);

  const start = useCallback(async () => {
    const target = targetRef.current;
    if (!target) return;
    const run = ++runRef.current;
    const alive = () => runRef.current === run;
    let notice: string | null = null;
    const patch = (
      next: Partial<Extract<DirectReceiveState, { kind: 'active' }>>,
    ) => {
      if (!alive()) return;
      setState((prev) =>
        prev.kind === 'active' ? { ...prev, ...next } : prev,
      );
    };
    setState({
      kind: 'active',
      code: target.code,
      phase: 'waiting',
      path: null,
      stats: null,
      resume: null,
      notice: null,
      fileName: null,
      fileSize: null,
    });
    try {
      const started = await startDirectReceive(
        target.code,
        target.secret,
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
          onFile: (fileName, fileSize) => patch({ fileName, fileSize }),
        },
        urlLevers(),
      );
      handleRef.current = started.handle;
      const result = await started.done;
      if (alive()) {
        setState({
          kind: 'done',
          code: target.code,
          path: result.path,
          stats: result.stats,
          notice,
          files: result.files,
          sinkKind: result.sinkKind,
        });
      }
    } catch (error) {
      if (!alive()) return;
      const plain = plainDirectError(error);
      if (plain.message === 'Cancelled.') {
        setState({
          kind: 'ready',
          code: target.code,
          partialBytes: 0,
          partialNames: [],
        });
        return;
      }
      setState({ kind: 'error', code: target.code, message: plain.message });
    }
  }, []);

  const cancel = useCallback(() => {
    runRef.current += 1;
    handleRef.current?.cancel();
    handleRef.current = null;
    const target = targetRef.current;
    setState(
      target
        ? { kind: 'ready', code: target.code, partialBytes: 0, partialNames: [] }
        : { kind: 'none' },
    );
  }, []);

  const dismiss = useCallback(() => {
    runRef.current += 1;
    handleRef.current?.cancel();
    handleRef.current = null;
    targetRef.current = null;
    setState({ kind: 'none' });
    window.history.replaceState({}, '', '/');
  }, []);

  return {
    directReceiveState: state,
    startDirectReceive: start,
    cancelDirectReceive: cancel,
    dismissDirectReceive: dismiss,
  };
}
