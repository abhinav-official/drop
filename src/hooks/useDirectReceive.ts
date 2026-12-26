import { useCallback, useEffect, useRef, useState } from 'react';
import {
  WAITING_WORDS,
  iceLeverFromUrl,
  peekResume,
  plainDirectError,
  startDirectReceive,
  type DirectHandle,
  type DirectPhase,
} from '../p2p/app-session';
import { parseShareLink } from '../p2p/signaling/secret';
import type { ResumeInfo } from '../p2p/transfer/sender';
import type { ReceivedFile } from '../p2p/transfer/receiver';
import type { SinkKind } from '../p2p/transfer/sink';
import type { TransferStats } from '../p2p/transfer/stats';
import type { FileProgress } from '../lib/file-progress';
import { reportDirectMetric } from '../lib/metrics';

export type DirectReceiveState =
  | { kind: 'none' }
  | { kind: 'bad-link' }
  | {
      kind: 'preview';
      code: string;
      files: Array<{ id: number; name: string; size: number }>;
      partialBytes: number;
    }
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
      stats: TransferStats | null;
      resume: ResumeInfo | null;
      notice: string | null;
      files: FileProgress[];
    }
  | {
      kind: 'done';
      code: string;
      stats: TransferStats | null;
      notice: string | null;
      files: ReceivedFile[];
      sinkKind: SinkKind | null;
    }
  | { kind: 'error'; code: string; message: string };

function urlLevers(): {
  iceServers?: RTCIceServer[];
  iceTransportPolicy?: RTCIceTransportPolicy;
  sinkRoute: 'opfs' | 'memory' | null;
} {
  try {
    const params = new URLSearchParams(window.location.search);
    const sink = params.get('sink');
    return {
      ...iceLeverFromUrl(),
      sinkRoute: sink === 'opfs' || sink === 'memory' ? sink : null,
    };
  } catch {
    return { sinkRoute: null };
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
  const confirmRef = useRef<((accepted: boolean) => void) | null>(null);
  const partialRef = useRef(0);
  const startRef = useRef<() => Promise<void>>(async () => undefined);

  useEffect(() => {
    const target = parseShareLink(window.location.href);
    if (!target || !target.secret) {
      // A /r/ address with no working secret stands a bad link.
      // Say so plain, never land silent on home.
      if (/^\/r\//.test(window.location.pathname)) {
        setState({ kind: 'bad-link' });
      }
      return;
    }
    targetRef.current = { code: target.code, secret: target.secret };
    let alive = true;
    void peekResume(target.code).then((partial) => {
      if (!alive) return;
      partialRef.current = partial?.haveBytes ?? 0;
      setState({
        kind: 'ready',
        code: target.code,
        partialBytes: partial?.haveBytes ?? 0,
        partialNames: partial?.fileNames ?? [],
      });
      // Connect at once: proof runs, then names and sizes stand
      // for consent before any byte lands.
      void startRef.current();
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
      stats: null,
      resume: null,
      notice: null,
      files: [],
    });
    try {
      const started = await startDirectReceive(
        target.code,
        target.secret,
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
          onFiles: (files) => patch({ files }),
          confirmManifest: (files) =>
            new Promise<boolean>((resolve) => {
              confirmRef.current = resolve;
              if (alive()) {
                setState({
                  kind: 'preview',
                  code: target.code,
                  files,
                  partialBytes: partialRef.current,
                });
              } else {
                resolve(false);
              }
            }),
        },
        urlLevers(),
      );
      handleRef.current = started.handle;
      const result = await started.done;
      if (alive()) {
        setState({
          kind: 'done',
          code: target.code,
          stats: result.stats,
          notice,
          files: result.files,
          sinkKind: result.sinkKind,
        });
      }
    } catch (error) {
      if (!alive()) return;
      const plain = plainDirectError(error);
      // Sender-reported funnel: the receiver adds only the two
      // failures the sender cannot see. See lib/metrics.
      if (plain.kind === 'wrong-link' || plain.kind === 'insecure-context') {
        reportDirectMetric('direct_failed', plain.kind);
      }
      if (
        plain.message === 'Cancelled.' ||
        plain.message.includes('declined')
      ) {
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

  startRef.current = start;

  const accept = useCallback(() => {
    const resolve = confirmRef.current;
    confirmRef.current = null;
    const target = targetRef.current;
    if (target) {
      setState({
        kind: 'active',
        code: target.code,
        phase: 'transferring',
        stats: null,
        resume: null,
        notice: null,
        files: [],
      });
    }
    resolve?.(true);
  }, []);

  const cancel = useCallback(() => {
    confirmRef.current?.(false);
    confirmRef.current = null;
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
    confirmRef.current?.(false);
    confirmRef.current = null;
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
    acceptDirectReceive: accept,
    cancelDirectReceive: cancel,
    dismissDirectReceive: dismiss,
  };
}
