import { useState } from 'react';
import { Dialog } from '@astryxdesign/core/Dialog';
import { Text } from '@astryxdesign/core/Text';
import { Button } from '@astryxdesign/core/Button';
import { CheckIcon, CloseIcon, FileIcon } from './BrandMark';
import { TransferDetail } from './TransferDetail';
import { TabLockChip } from './TabLockChip';
import { deriveTabLock } from '../../../hooks/useBeforeUnload';
import { formatDuration, formatSize, formatSpeed } from '../../../lib/format';
import type { DirectSendState } from '../../../hooks/useDirectSend';

interface DirectSendModalProps {
  files: File[];
  state: Exclude<DirectSendState, { kind: 'idle' }>;
  /** Stop the live session. The link dies with it. */
  onCancel: () => void;
  /** Hide the modal view only. The session stands live. */
  onHide: () => void;
  onDone: () => void;
}

const primaryStyle: React.CSSProperties = {
  width: '100%',
  height: 48,
  borderRadius: 12,
  background: 'var(--drop-accent)',
  color: 'var(--drop-on-accent)',
  border: 'none',
  fontWeight: 600,
};
const secondaryStyle: React.CSSProperties = {
  height: 48,
  borderRadius: 10,
  background: 'var(--drop-card)',
  color: 'var(--drop-ink)',
  border: '1px solid var(--drop-line)',
  flex: 1,
  fontWeight: 500,
};
const dangerStyle: React.CSSProperties = {
  ...secondaryStyle,
  color: 'var(--drop-danger)',
  border: '1px solid var(--drop-danger-line)',
  background: 'var(--drop-danger-wash)',
};

function isLocalLink(link: string | undefined): boolean {
  if (!link) return false;
  try {
    const host = new URL(link).hostname;
    return host === 'localhost' || host === '127.0.0.1' || host === '::1';
  } catch {
    return false;
  }
}

export function DirectSendModal({
  files,
  state,
  onCancel,
  onHide,
  onDone,
}: DirectSendModalProps) {
  const totalBytes = files.reduce((sum, file) => sum + file.size, 0);
  const setLabel = files.length === 1 ? files[0].name : `${files.length} files`;
  const [linkCopied, setLinkCopied] = useState(false);
  const [confirmingStop, setConfirmingStop] = useState(false);
  const isDone = state.kind === 'done';
  const isError = state.kind === 'error';
  const isLive = state.kind === 'active';
  const code = state.code;
  const link = state.link;
  const localLink = isLocalLink(link);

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
          text: `I am sending you ${setLabel} with drop. Open the link while I keep this tab open.`,
          url: link,
        });
      } catch {
        /* ignore */
      }
    } else {
      await copyLink();
    }
  };

  // A live session never dies on an outside tap or the Escape key.
  // purpose="form" stops the backdrop tap from closing at all; an
  // Escape close request lands here and turns into the plain
  // confirmation instead. Only Stop send ends the session.
  const requestClose = () => {
    if (isLive) setConfirmingStop(true);
    else if (isDone) onDone();
    else onCancel();
  };

  return (
    <Dialog
      isOpen={true}
      onOpenChange={(open) => {
        if (!open) requestClose();
      }}
      width={440}
      maxHeight="calc(100dvh - 32px)"
      purpose={isLive ? 'form' : 'info'}
      padding={0}
      style={{
        border: 'none',
        outline: 'none',
        borderRadius: 20,
        boxShadow: '0 16px 48px var(--drop-shadow-16)',
        maxWidth: 'min(440px, calc(100vw - 24px))',
      }}
    >
      <div
        data-testid="direct-send-modal"
        className="modal-shell"
        style={{
          background: 'var(--drop-card)',
          borderRadius: 20,
        }}
      >
        <div
          className="modal-header"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 12,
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
                fontWeight: 600,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {setLabel}
            </Text>
            <Text as="span" style={{ fontSize: 13, color: 'var(--drop-muted)' }}>
              {formatSize(totalBytes)}
            </Text>
          </div>
          <button
            type="button"
            aria-label="Close"
            className="modal-close"
            onClick={requestClose}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              background: 'var(--drop-surface-2)',
              border: 'none',
              cursor: 'pointer',
              color: 'var(--drop-ink)',
              padding: 0,
            }}
          >
            <CloseIcon />
          </button>
        </div>
        <div className="modal-scroll" data-testid="direct-send-scroll">

        {isDone ? (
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
                alignSelf: 'center',
              }}
            >
              <CheckIcon />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <Text as="p" style={{ fontSize: 16, fontWeight: 600, margin: 0 }}>
                Sent
              </Text>
              <Text as="p" style={{ fontSize: 13, color: 'var(--drop-muted)', margin: 0, lineHeight: 1.5 }}>
                {state.stats
                  ? ` · ${formatDuration(state.stats.elapsedMs)} · ${formatSpeed(state.stats.averageSpeedBps)} average`
                  : ''}
              </Text>
              {state.notice ? (
                <Text as="p" style={{ fontSize: 12, color: 'var(--drop-muted)', margin: 0 }}>
                  {state.notice}
                </Text>
              ) : null}
            </div>
            <TransferDetail
              direction="upload"
              stats={state.stats}
              resume={null}
              notice={null}
              phase="done"
              files={state.files}
            />
          </>
        ) : isError ? (
          <Text as="p" style={{ color: 'var(--drop-danger)', fontSize: 14, margin: 0, lineHeight: 1.55 }}>
            {state.message}
          </Text>
        ) : (
          <>
            {code ? (
              <div
                style={{
                  background: 'var(--drop-surface-2)',
                  border: '1px solid var(--drop-line-soft)',
                  borderRadius: 16,
                  padding: '18px 12px 14px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                  alignItems: 'center',
                }}
              >
                <Text as="p" style={{ fontSize: 12, fontWeight: 600, color: 'var(--drop-ink-2)', margin: 0, letterSpacing: '0.08em', textTransform: 'uppercase' }}>
                  Shareable link
                </Text>
                <div
                  data-testid="direct-code"
                  className="direct-code"
                  style={{ fontSize: 28, fontWeight: 700, letterSpacing: '0.14em', lineHeight: 1, paddingLeft: '0.14em' }}
                >
                  {code}
                </div>
                {state.phase === 'waiting' ? (
                  <Text as="p" style={{ fontSize: 13, color: 'var(--drop-muted)', margin: 0, lineHeight: 1.55, maxWidth: 340 }}>
                    Waiting. Copy the link and keep this tab open.
                  </Text>
                ) : state.phase === 'connecting' ? (
                  <Text as="p" style={{ fontSize: 13, color: 'var(--drop-muted)', margin: 0, lineHeight: 1.55, maxWidth: 340 }}>
                    Connecting. Keep this tab open.
                  </Text>
                ) : (
                  <Text as="p" style={{ fontSize: 13, color: 'var(--drop-muted)', margin: 0, lineHeight: 1.55 }}>
                    Sending. Keep this tab open.
                  </Text>
                )}
              </div>
            ) : null}
            {state.notice && state.phase === 'connecting' ? (
              <Text as="p" style={{ fontSize: 12, color: 'var(--drop-muted)', margin: 0, lineHeight: 1.5 }}>
                {state.notice}
              </Text>
            ) : null}
            {link ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ display: 'flex', gap: 8, width: '100%' }}>
                  <Button label="Copy link" variant="primary" style={{ ...primaryStyle, flex: 1, width: 'auto' }} onClick={() => void copyLink()}>
                    {linkCopied ? 'Link copied' : 'Copy link'}
                  </Button>
                  <Button label="Share" variant="secondary" style={secondaryStyle} onClick={() => void shareLink()}>
                    Share
                  </Button>
                </div>
                <Text
                  as="p"
                  data-testid="direct-link"
                  style={{
                    fontSize: 11,
                    color: 'var(--drop-muted)',
                    margin: 0,
                    wordBreak: 'break-all',
                    lineHeight: 1.5,
                    background: 'var(--drop-surface-2)',
                    border: '1px solid var(--drop-line-soft)',
                    borderRadius: 10,
                    padding: '8px 10px',
                    textAlign: 'left',
                  }}
                >
                  {link}
                </Text>
                <Text as="p" style={{ fontSize: 12, color: 'var(--drop-ink-2)', margin: 0, lineHeight: 1.5, textAlign: 'left' }}>
                  Share this link privately.
                </Text>
                {localLink ? (
                  <Text
                    as="p"
                    data-testid="local-link-warning"
                    style={{
                      fontSize: 12,
                      color: 'var(--drop-warn-ink)',
                      background: 'var(--drop-warn-wash)',
                      border: '1px solid var(--drop-warn-line)',
                      borderRadius: 10,
                      padding: '8px 10px',
                      margin: 0,
                      lineHeight: 1.5,
                      textAlign: 'left',
                    }}
                  >
                    This link works on this machine only. It carries a local
                    address because this page stands open locally. On the live
                    site the link carries the site address and works anywhere.
                  </Text>
                ) : null}
              </div>
            ) : null}
            <TabLockChip
              state={deriveTabLock({
                sendKind: 'idle',
                directSendKind: state.kind,
                directReceiveKind: 'none',
                receiveDownloading: false,
                directSendPhase: state.phase,
                directSendPercent: state.stats?.percent ?? null,
              })}
            />
            <TransferDetail
              direction="upload"
              stats={state.stats}
              resume={state.resume}
              notice={state.phase === 'connecting' ? null : state.notice}
              phase={state.phase === 'transferring' ? 'flowing' : 'searching'}
              files={state.files}
            />
          </>
        )}
        </div>
        <div className="modal-footer">
        {isDone ? (
          <Button label="Done" variant="primary" width="100%" style={primaryStyle} onClick={onDone}>
            Done
          </Button>
        ) : isError ? (
          <Button label="Close" variant="secondary" style={{ ...secondaryStyle, width: '100%', flex: 'none' }} onClick={onCancel}>
            Close
          </Button>
        ) : confirmingStop ? (
              <div
                data-testid="stop-confirm"
                style={{
                  border: '1px solid var(--drop-danger-line)',
                  background: 'var(--drop-danger-wash)',
                  borderRadius: 14,
                  padding: 14,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10,
                }}
              >
                <Text as="p" style={{ fontSize: 14, fontWeight: 600, margin: 0 }}>
                  Stop this send?
                </Text>
                <Text as="p" style={{ fontSize: 13, color: 'var(--drop-muted)', margin: 0, lineHeight: 1.55 }}>
                  The transfer stops and the link dies. To keep it live, hide
                  this window instead. A live bar on the home screen brings
                  you back to the link.
                </Text>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <Button
                    label="Keep sending"
                    variant="secondary"
                    style={secondaryStyle}
                    onClick={() => setConfirmingStop(false)}
                  >
                    Keep sending
                  </Button>
                  <Button label="Hide, keep sending" variant="secondary" style={secondaryStyle} onClick={onHide}>
                    Hide, keep sending
                  </Button>
                  <Button label="Stop send" variant="secondary" style={dangerStyle} onClick={onCancel}>
                    Stop send
                  </Button>
                </div>
              </div>
            ) : (
              <div style={{ display: 'flex', gap: 8 }}>
                <Button label="Hide, keep sending" variant="secondary" style={secondaryStyle} onClick={onHide}>
                  Hide, keep sending
                </Button>
                <Button
                  label="Cancel direct send"
                  variant="secondary"
                  style={dangerStyle}
                  onClick={() => setConfirmingStop(true)}
                >
                  Cancel
                </Button>
              </div>
            )}
        </div>
      </div>
    </Dialog>
  );
}
