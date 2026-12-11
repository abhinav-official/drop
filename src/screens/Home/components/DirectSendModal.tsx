import { useState } from 'react';
import { Dialog } from '@astryxdesign/core/Dialog';
import { Text } from '@astryxdesign/core/Text';
import { Button } from '@astryxdesign/core/Button';
import { CheckIcon, CloseIcon, FileIcon } from './BrandMark';
import { TransferDetail } from './TransferDetail';
import { formatDuration, formatSize, formatSpeed } from '../../../lib/format';
import type { DirectSendState } from '../../../hooks/useDirectSend';

interface DirectSendModalProps {
  files: File[];
  state: Exclude<DirectSendState, { kind: 'idle' }>;
  onCancel: () => void;
  onDone: () => void;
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
  flex: 1,
};

export function DirectSendModal({ files, state, onCancel, onDone }: DirectSendModalProps) {
  const totalBytes = files.reduce((sum, file) => sum + file.size, 0);
  const setLabel =
    files.length === 1 ? files[0].name : `${files.length} files`;
  const [linkCopied, setLinkCopied] = useState(false);
  const isDone = state.kind === 'done';
  const isError = state.kind === 'error';
  const code = state.kind === 'error' ? state.code : state.code;
  const link = state.kind === 'error' ? state.link : state.link;

  const copyLink = async () => {
    if (!link) return;
    await navigator.clipboard.writeText(link);
    setLinkCopied(true);
    setTimeout(() => setLinkCopied(false), 1500);
  };
  const shareLink = async () => {
    if (!link) return;
    if (navigator.share) {
      try {
        await navigator.share({
          title: 'drop',
          text: `I am sending you ${setLabel} directly with drop. Open the link while I keep this tab open.`,
          url: link,
        });
      } catch {
        /* ignore */
      }
    } else {
      await copyLink();
    }
  };

  return (
    <Dialog
      isOpen={true}
      onOpenChange={(open) => {
        if (!open && !isDone) onCancel();
      }}
      width={420}
      purpose="info"
      padding={6}
      style={{
        border: 'none',
        outline: 'none',
        borderRadius: 20,
        boxShadow: '0 16px 48px rgba(20,20,20,0.16)',
      }}
    >
      <div
        style={{
          position: 'relative',
          background: '#FFFFFF',
          borderRadius: 20,
          padding: 24,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 12,
          textAlign: 'center',
        }}
      >
        {!isDone && (
          <button
            type="button"
            aria-label="Close"
            onClick={onCancel}
            style={{
              position: 'absolute',
              top: 12,
              right: 12,
              background: 'transparent',
              border: 'none',
              cursor: 'pointer',
              color: '#6F6F6F',
              padding: 4,
              borderRadius: 6,
            }}
          >
            <CloseIcon />
          </button>
        )}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            width: '100%',
          }}
        >
          <FileIcon />
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 2,
              minWidth: 0,
              flex: 1,
              textAlign: 'left',
            }}
          >
            <Text
              as="span"
              style={{
                fontSize: 15,
                fontWeight: 500,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {setLabel}
            </Text>
            <Text as="span" style={{ fontSize: 13, color: '#6F6F6F' }}>
              {formatSize(totalBytes)} · direct, nothing stored
            </Text>
          </div>
        </div>

        {isDone ? (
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
              Sent directly
            </Text>
            <Text as="p" style={{ fontSize: 13, color: '#6F6F6F', margin: 0, lineHeight: 1.5 }}>
              Direct connection
              {state.stats
                ? ` · ${formatDuration(state.stats.elapsedMs)} · ${formatSpeed(state.stats.averageSpeedBps)} average`
                : ''}
            </Text>
            {state.notice ? (
              <Text as="p" style={{ fontSize: 12, color: '#6F6F6F', margin: 0 }}>
                {state.notice}
              </Text>
            ) : null}
            <TransferDetail
              direction="upload"
              stats={state.stats}
              resume={null}
              notice={null}
              phase="done"
              files={state.files}
            />
            <Button label="Done" variant="primary" width="100%" style={primaryStyle} onClick={onDone}>
              Done
            </Button>
          </>
        ) : isError ? (
          <>
            <Text as="p" style={{ color: '#D32F2F', fontSize: 14, margin: 0, lineHeight: 1.5 }}>
              {state.message}
            </Text>
            <Button label="Close" variant="secondary" style={{ ...secondaryStyle, width: '100%' }} onClick={onCancel}>
              Close
            </Button>
          </>
        ) : (
          <>
            {code ? (
              <div
                data-testid="direct-code"
                style={{ fontSize: 48, fontWeight: 700, letterSpacing: '0.12em', lineHeight: 1 }}
              >
                {code}
              </div>
            ) : null}
            {state.phase === 'waiting' ? (
              <Text as="p" style={{ fontSize: 13, color: '#6F6F6F', margin: 0, lineHeight: 1.5 }}>
                Waiting for the receiver. Send them the full link and keep
                this tab open. Anyone with the full link can receive the files.
              </Text>
            ) : state.phase === 'connecting' ? (
              <Text as="p" style={{ fontSize: 13, color: '#6F6F6F', margin: 0, lineHeight: 1.5 }}>
                Receiver is here. Connecting directly. The transfer waits
                for the connection; no server carries the files.
              </Text>
            ) : null}
            {state.notice && state.phase === 'connecting' ? (
              <Text as="p" style={{ fontSize: 12, color: '#6F6F6F', margin: 0, lineHeight: 1.45 }}>
                {state.notice}
              </Text>
            ) : null}
            {link && state.phase === 'waiting' ? (
              <div style={{ display: 'flex', gap: 8, width: '100%' }}>
                <Button label="Copy link" variant="secondary" style={secondaryStyle} onClick={() => void copyLink()}>
                  {linkCopied ? 'Link copied' : 'Copy link'}
                </Button>
                <Button label="Share" variant="secondary" style={secondaryStyle} onClick={() => void shareLink()}>
                  Share
                </Button>
              </div>
            ) : null}
            {link ? (
              <Text
                as="p"
                data-testid="direct-link"
                style={{
                  fontSize: 11,
                  color: '#9A9A9A',
                  margin: 0,
                  wordBreak: 'break-all',
                  lineHeight: 1.4,
                }}
              >
                {link}
              </Text>
            ) : null}
            <TransferDetail
              direction="upload"
              stats={state.stats}
              resume={state.resume}
              notice={state.phase === 'connecting' ? null : state.notice}
              phase={state.phase === 'transferring' ? 'flowing' : 'searching'}
              files={state.files}
            />
            <Button
              label="Cancel direct send"
              variant="secondary"
              style={{ ...secondaryStyle, width: '100%' }}
              onClick={onCancel}
            >
              Cancel
            </Button>
          </>
        )}
      </div>
    </Dialog>
  );
}
