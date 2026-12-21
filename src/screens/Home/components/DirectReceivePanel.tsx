import { Text } from '@astryxdesign/core/Text';
import { Button } from '@astryxdesign/core/Button';
import { CheckIcon, FileIcon } from './BrandMark';
import { TransferDetail } from './TransferDetail';
import { TabLockChip } from './TabLockChip';
import { deriveTabLock } from '../../../hooks/useBeforeUnload';
import { initFileProgress, completeFileProgress } from '../../../lib/file-progress';
import { formatDuration, formatSize, formatSpeed } from '../../../lib/format';
import type { DirectReceiveState } from '../../../hooks/useDirectReceive';

interface DirectReceivePanelProps {
  state: Exclude<DirectReceiveState, { kind: 'none' }>;
  onStart: () => void;
  onAccept: () => void;
  onCancel: () => void;
  onDismiss: () => void;
}

const primaryStyle: React.CSSProperties = {
  width: '100%',
  height: 48,
  borderRadius: 12,
  background: 'var(--drop-accent)',
  color: 'var(--drop-on-accent)',
  border: 'none',
};
const secondaryStyle: React.CSSProperties = {
  height: 48,
  borderRadius: 8,
  background: 'var(--drop-card)',
  color: 'var(--drop-ink)',
  border: '1px solid var(--drop-line)',
  width: '100%',
};

/**
 * Link landing state in the receive panel: /r/CODE#secret opens
 * here. Nothing is stored on a server; the sender must stand online.
 */
export function DirectReceivePanel({
  state,
  onStart,
  onAccept,
  onCancel,
  onDismiss,
}: DirectReceivePanelProps) {
  const saveFile = (blob: Blob | null, name: string) => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const saveAll = (files: Array<{ blob: Blob | null; entry: { name: string } }>) => {
    files.forEach((file, index) => {
      if (!file.blob) return;
      setTimeout(() => saveFile(file.blob, file.entry.name), index * 350);
    });
  };

  return (
    <div
      data-testid="direct-receive"
      style={{ display: 'flex', flexDirection: 'column', gap: 12, alignItems: 'center', textAlign: 'center', width: '100%', minWidth: 0 }}
    >
      {state.kind === 'bad-link' ? (
        <>
          <Text as="p" style={{ fontSize: 15, fontWeight: 600, margin: 0 }}>
            This link does not work
          </Text>
          <Text as="p" role="alert" style={{ fontSize: 13, color: 'var(--drop-danger)', background: 'var(--drop-danger-wash)', border: '1px solid var(--drop-danger-line)', borderRadius: 10, padding: '10px 12px', margin: 0, lineHeight: 1.55 }}>
            It may be old, or the sender may have closed their tab. Ask the
            sender for a new link. Direct links work only while the sender
            stays online.
          </Text>
          <Button label="Enter a code instead" variant="primary" width="100%" style={primaryStyle} onClick={onDismiss}>
            Enter a code instead
          </Button>
        </>
      ) : state.kind === 'preview' ? (
        <>
          <Text as="p" style={{ fontSize: 15, fontWeight: 600, margin: 0 }}>
            {state.files.length === 1
              ? '1 file is ready for you'
              : `${state.files.length} files are ready for you`}
            {' · '}
            {formatSize(state.files.reduce((sum, f) => sum + f.size, 0))}
          </Text>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4, width: '100%', maxHeight: 220, overflowY: 'auto' }}>
            {state.files.map((file) => (
              <div
                key={file.id}
                style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 10px', border: '1px solid var(--drop-line)', borderRadius: 8, background: 'var(--drop-card)', textAlign: 'left' }}
              >
                <Text as="span" style={{ fontSize: 13, flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {file.name}
                </Text>
                <Text as="span" style={{ fontSize: 12, color: 'var(--drop-ink-2)', flexShrink: 0 }}>
                  {formatSize(file.size)}
                </Text>
              </div>
            ))}
          </div>
          <Text as="p" style={{ fontSize: 13, color: 'var(--drop-ink-2)', margin: 0, lineHeight: 1.55 }}>
            They come straight from the sender's browser, sealed end to end.
            Nothing is stored on a server. Keep this tab open until it
            finishes.
            {state.partialBytes > 0
              ? ` ${formatSize(state.partialBytes)} already on this device; receiving resumes where it stopped.`
              : ''}
          </Text>
          <TabLockChip state={{ mode: 'waiting', percent: null }} />
          <Button label="Receive" variant="primary" width="100%" style={primaryStyle} onClick={onAccept}>
            Receive
          </Button>
          <Button label="Decline" variant="secondary" style={secondaryStyle} onClick={onCancel}>
            Decline
          </Button>
        </>
      ) : state.kind === 'ready' ? (
        <>
          <div
            style={{
              width: 48,
              height: 48,
              borderRadius: 24,
              background: 'color-mix(in srgb, var(--drop-accent) 10%, transparent)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <FileIcon />
          </div>
          <Text as="p" style={{ fontSize: 15, fontWeight: 600, margin: 0 }}>
            A direct transfer is coming to you
          </Text>
          <Text as="p" style={{ fontSize: 13, color: 'var(--drop-ink-2)', margin: 0, lineHeight: 1.5 }}>
            Connecting to the sender. File names and sizes stand here for
            your OK before anything moves. Nothing is stored on a server.
          </Text>
          {state.partialBytes > 0 ? (
            <Text as="p" style={{ fontSize: 13, color: 'var(--drop-ink)', margin: 0, lineHeight: 1.5, maxWidth: '100%', overflowWrap: 'anywhere' }}>
              {formatSize(state.partialBytes)} already on this device
              {state.partialNames.length
                ? ` (${state.partialNames.join(', ')})`
                : ''}
              . Receiving resumes where it stopped.
            </Text>
          ) : null}
          <Button label="Receive" variant="primary" width="100%" style={primaryStyle} onClick={onStart}>
            Receive
          </Button>
          <Button label="Not now" variant="secondary" style={secondaryStyle} onClick={onDismiss}>
            Not now
          </Button>
        </>
      ) : state.kind === 'active' ? (
        <>
          <Text as="p" style={{ fontSize: 15, fontWeight: 600, margin: 0 }}>
            {state.phase === 'waiting'
              ? 'Waiting for the sender…'
              : state.phase === 'connecting'
                ? 'Sender is here. Connecting directly. The transfer waits for the connection; no server carries the files.'
                : (state.stats?.percent ?? 0) >= 100
                  ? 'Finishing. Saving the file on this device. Keep this tab open.'
                  : 'Receiving directly'}
          </Text>
          {state.files.length > 0 ? (
            <Text as="p" style={{ fontSize: 13, color: 'var(--drop-muted)', margin: 0, maxWidth: '100%', overflowWrap: 'anywhere', lineHeight: 1.5 }}>
              {state.files.length === 1
                ? state.files[0].name
                : `${state.files.length} files`}{' '}
              · {formatSize(state.files.reduce((sum, f) => sum + f.size, 0))}
            </Text>
          ) : null}
          <TabLockChip
            state={deriveTabLock({
              sendKind: 'idle',
              directSendKind: 'idle',
              directReceiveKind: state.kind,
              receiveDownloading: false,
              directReceivePhase: state.phase,
              directReceivePercent: state.stats?.percent ?? null,
            })}
          />
          <TransferDetail
            direction="download"
            stats={state.stats}
            resume={state.resume}
            notice={state.notice}
            phase={state.phase === 'transferring' ? 'flowing' : 'searching'}
            files={state.files}
          />
          {(state.stats?.percent ?? 0) >= 100 ? null : (
            <Button label="Cancel receive" variant="secondary" style={secondaryStyle} onClick={onCancel}>
              Cancel
            </Button>
          )}
        </>
      ) : state.kind === 'done' ? (
        <>
          <div
            style={{
              width: 56,
              height: 56,
              borderRadius: 28,
              background: 'color-mix(in srgb, var(--drop-accent) 10%, transparent)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <CheckIcon />
          </div>
          <Text as="p" style={{ fontSize: 15, fontWeight: 600, margin: 0 }}>
            All files are here. Save them now.
          </Text>
          <Text as="p" style={{ fontSize: 13, color: 'var(--drop-ink-2)', margin: 0, lineHeight: 1.5 }}>
            {state.files.length === 1 ? '1 file' : `${state.files.length} files`}
            {' · '}
            {formatSize(state.files.reduce((sum, f) => sum + f.entry.size, 0))}
            . Closing this tab loses unsaved files.
          </Text>
          {state.files.some((file) => file.blob) ? (
            <Button
              label="Save all"
              variant="primary"
              width="100%"
              style={primaryStyle}
              onClick={() => saveAll(state.files)}
            >
              {state.files.filter((file) => file.blob).length === 1
                ? 'Save file'
                : 'Save all files'}
            </Button>
          ) : null}
          <TransferDetail
            direction="download"
            stats={state.stats}
            resume={null}
            notice={null}
            phase="done"
            files={completeFileProgress(
              initFileProgress(
                state.files.map((file) => ({
                  id: file.entry.id,
                  name: file.entry.name,
                  size: file.entry.size,
                })),
              ),
            )}
          />
          {state.files
            .filter((file) => file.resumedBytes > 0)
            .map((file) => (
              <Text
                key={`resumed-${file.entry.id}`}
                as="p"
                style={{ fontSize: 12, color: 'var(--drop-muted)', margin: 0 }}
              >
                {file.entry.name}: {formatSize(file.resumedBytes)} resumed
              </Text>
            ))}
          <Text as="p" style={{ fontSize: 13, color: 'var(--drop-muted)', margin: 0 }}>
            Direct connection
            {state.stats
              ? ` · ${formatDuration(state.stats.elapsedMs)} · ${formatSpeed(state.stats.averageSpeedBps)} average`
              : ''}
          </Text>
          {state.notice ? (
            <Text as="p" style={{ fontSize: 12, color: 'var(--drop-muted)', margin: 0 }}>
              {state.notice}
            </Text>
          ) : null}
          {state.files.map((file) =>
            file.blob ? (
              <Button
                key={`save-${file.entry.id}`}
                label={`Save ${file.entry.name}`}
                variant="secondary"
                width="100%"
                style={{ ...secondaryStyle, maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', padding: '0 16px' }}
                onClick={() => saveFile(file.blob, file.entry.name)}
              >
                {state.files.length === 1
                  ? 'Save file'
                  : `Save ${file.entry.name}`}
              </Button>
            ) : (
              <Text
                key={`saved-${file.entry.id}`}
                as="p"
                style={{ fontSize: 13, color: 'var(--drop-ink)', margin: 0, wordBreak: 'break-word' }}
              >
                {file.entry.name}: saved where you picked.
              </Text>
            ),
          )}
          <Button label="Done" variant="secondary" style={secondaryStyle} onClick={onDismiss}>
            Done
          </Button>
        </>
      ) : (
        <>
          <Text as="p" style={{ color: 'var(--drop-danger)', fontSize: 14, margin: 0, lineHeight: 1.5 }}>
            {state.message}
          </Text>
          <Button label="Try again" variant="primary" width="100%" style={primaryStyle} onClick={onStart}>
            Try again
          </Button>
          <Button label="Close" variant="secondary" style={secondaryStyle} onClick={onDismiss}>
            Close
          </Button>
        </>
      )}
    </div>
  );
}
