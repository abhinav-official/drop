import { Text } from '@astryxdesign/core/Text';
import { Button } from '@astryxdesign/core/Button';
import { CheckIcon, FileIcon } from './BrandMark';
import { TransferDetail } from './TransferDetail';
import { formatDuration, formatSize, formatSpeed } from '../../../lib/format';
import type { DirectReceiveState } from '../../../hooks/useDirectReceive';

interface DirectReceivePanelProps {
  state: Exclude<DirectReceiveState, { kind: 'none' }>;
  onStart: () => void;
  onCancel: () => void;
  onDismiss: () => void;
}

const primaryStyle: React.CSSProperties = {
  width: '100%',
  height: 48,
  borderRadius: 12,
  background: '#E03E00',
  color: '#FFFFFF',
  border: 'none',
};
const secondaryStyle: React.CSSProperties = {
  height: 40,
  borderRadius: 8,
  background: '#FFFFFF',
  color: '#141414',
  border: '1px solid #E6E4DF',
  width: '100%',
};

/**
 * Link landing state in the receive panel: /r/CODE#secret opens
 * here. Nothing is stored on a server; the sender must stand online.
 */
export function DirectReceivePanel({
  state,
  onStart,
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

  return (
    <div
      data-testid="direct-receive"
      style={{ display: 'flex', flexDirection: 'column', gap: 12, alignItems: 'center', textAlign: 'center' }}
    >
      {state.kind === 'ready' ? (
        <>
          <div
            style={{
              width: 48,
              height: 48,
              borderRadius: 24,
              background: 'rgba(224,62,0,0.10)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <FileIcon />
          </div>
          <Text as="p" style={{ fontSize: 15, fontWeight: 600, margin: 0 }}>
            A file is coming directly to you
          </Text>
          <Text as="p" style={{ fontSize: 13, color: '#6F6F6F', margin: 0, lineHeight: 1.5 }}>
            Room {state.code}. Nothing is stored on a server, so the sender
            must keep their tab open while it moves.
          </Text>
          {state.partialBytes > 0 ? (
            <Text as="p" style={{ fontSize: 13, color: '#141414', margin: 0, lineHeight: 1.5 }}>
              {formatSize(state.partialBytes)} already on this device
              {state.partialNames.length
                ? ` (${state.partialNames.join(', ')})`
                : ''}
              . Receiving resumes where it stopped.
            </Text>
          ) : null}
          <Button label="Receive file" variant="primary" width="100%" style={primaryStyle} onClick={onStart}>
            Receive file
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
                ? 'Sender is here. Connecting…'
                : 'Receiving directly'}
          </Text>
          {state.fileName ? (
            <Text as="p" style={{ fontSize: 13, color: '#6F6F6F', margin: 0, wordBreak: 'break-word' }}>
              {state.fileName}
              {state.fileSize !== null ? ` · ${formatSize(state.fileSize)}` : ''}
            </Text>
          ) : null}
          <TransferDetail
            direction="download"
            path={state.path}
            stats={state.stats}
            resume={state.resume}
            notice={state.notice}
          />
          <Button label="Cancel receive" variant="secondary" style={secondaryStyle} onClick={onCancel}>
            Cancel
          </Button>
        </>
      ) : state.kind === 'done' ? (
        <>
          <div
            style={{
              width: 56,
              height: 56,
              borderRadius: 28,
              background: 'rgba(224,62,0,0.10)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <CheckIcon />
          </div>
          <Text as="p" style={{ fontSize: 15, fontWeight: 600, margin: 0 }}>
            Received
          </Text>
          {state.files.map((file) => (
            <Text
              key={file.entry.id}
              as="p"
              style={{ fontSize: 13, color: '#6F6F6F', margin: 0, wordBreak: 'break-word' }}
            >
              {file.entry.name} · {formatSize(file.entry.size)}
              {file.resumedBytes > 0
                ? ` · ${formatSize(file.resumedBytes)} resumed`
                : ''}
            </Text>
          ))}
          <Text as="p" style={{ fontSize: 13, color: '#6F6F6F', margin: 0 }}>
            {state.path === 'direct' ? 'Direct connection' : 'Sealed relay'}
            {state.stats
              ? ` · ${formatDuration(state.stats.elapsedMs)} · ${formatSpeed(state.stats.averageSpeedBps)} average`
              : ''}
          </Text>
          {state.notice ? (
            <Text as="p" style={{ fontSize: 12, color: '#6F6F6F', margin: 0 }}>
              {state.notice}
            </Text>
          ) : null}
          {state.sinkKind === 'file-system-access' ? (
            <Text as="p" style={{ fontSize: 13, color: '#141414', margin: 0 }}>
              Saved where you picked.
            </Text>
          ) : (
            state.files.map((file) => (
              <Button
                key={`save-${file.entry.id}`}
                label={`Save ${file.entry.name}`}
                variant="primary"
                width="100%"
                style={primaryStyle}
                onClick={() => saveFile(file.blob, file.entry.name)}
              >
                Save file
              </Button>
            ))
          )}
          <Button label="Done" variant="secondary" style={secondaryStyle} onClick={onDismiss}>
            Done
          </Button>
        </>
      ) : (
        <>
          <Text as="p" style={{ color: '#D32F2F', fontSize: 14, margin: 0, lineHeight: 1.5 }}>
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
