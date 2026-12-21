import { useState } from 'react';
import { Text } from '@astryxdesign/core/Text';
import { Button } from '@astryxdesign/core/Button';
import { Dropzone } from './Dropzone';
import type { SendState } from '../../../hooks/useSend';
import { UploadModal } from './UploadModal';
import { buildShareUrl } from '../../../lib/share';
import { openAdLink } from '../../../lib/ads';
import { decideModeForFiles, type SendMode } from '../../../lib/mode';
import { ModeSwitch } from './ModeSwitch';
import { DirectSendModal } from './DirectSendModal';
import { AnimatedNumber } from './AnimatedNumber';
import { TabLockChip } from './TabLockChip';
import { deriveTabLock } from '../../../hooks/useBeforeUnload';
import { formatPercent } from '../../../lib/format';
import type { useDirectSend } from '../../../hooks/useDirectSend';

interface SendPanelProps {
  file: File | null;
  files: File[];
  setFiles: (files: File[]) => void;
  sendState: SendState;
  progress: number;
  onFiles: (files: File[]) => void;
  onRemoveFile: (index: number) => void;
  onSend: () => void;
  onCancelUpload: () => void;
  onReset: () => void;
  direct: ReturnType<typeof useDirectSend>;
}

export function SendPanel({ file, files, setFiles, sendState, progress, onFiles, onRemoveFile, onSend, onCancelUpload, onReset, direct }: SendPanelProps) {
  const [linkCopied, setLinkCopied] = useState(false);
  const [choice, setChoice] = useState<SendMode>('code');
  const decision = files.length > 0 ? decideModeForFiles(files, choice) : null;
  const directActive = direct.directSendState.kind !== 'idle';
  // Hiding the modal view never kills the live session. The bar
  // below stands as the road back to the link until the session
  // finishes or the user stops it.
  const [hiddenCode, setHiddenCode] = useState<string | null>(null);
  const directCode =
    direct.directSendState.kind === 'idle'
      ? null
      : (direct.directSendState.code ?? 'live');
  const modalOpen = directActive && hiddenCode !== directCode;
  const directPercent =
    direct.directSendState.kind === 'active'
      ? (direct.directSendState.stats?.percent ?? null)
      : direct.directSendState.kind === 'done'
        ? 100
        : null;
  const primaryStyle: React.CSSProperties = { width: '100%', height: 48, borderRadius: 12, background: 'var(--drop-accent)', color: 'var(--drop-on-accent)', border: 'none' };
  const disabledPrimaryStyle: React.CSSProperties = { width: '100%', height: 48, borderRadius: 12, background: 'var(--drop-disabled-bg)', color: 'var(--drop-faint)', border: 'none' };

  return (
    <section className="drop-panel drop-panel--send anim-in anim-delay-1" style={{ background: 'var(--drop-card)', border: '1px solid var(--drop-line)', borderRadius: 20, padding: 28, display: 'flex', flexDirection: 'column', gap: 16, boxShadow: '0 8px 32px var(--drop-shadow-08)', minHeight: 0 }}>
      <Dropzone
        files={files}
        onFiles={(picked) => {
          onFiles(picked);
        }}
        onRemove={(index) => {
          onRemoveFile(index);
        }}
        onClear={() => {
          setFiles([]);
        }}
      />
      {!directActive && sendState.kind === 'idle' && (
        <ModeSwitch decision={decision} selectedMode={choice} onPick={setChoice} />
      )}
      {sendState.kind === 'error' && <Text as="p" style={{ color: 'var(--drop-danger)', fontSize: 13, margin: 0 }}>{sendState.message}</Text>}
      <div style={{ marginTop: 'auto', width: '100%', display: 'block' }}>
        <Button
          label={(decision?.mode ?? choice) === 'direct' ? 'Get shareable link' : 'Get code and link'}
          variant="primary"
          width="100%"
          style={file && sendState.kind !== 'sending' && !directActive ? primaryStyle : disabledPrimaryStyle}
          onClick={() => {
            openAdLink('send');
            if (files.length > 0 && decision?.mode === 'direct') void direct.startDirect(files);
            else onSend();
          }}
          isDisabled={!file || sendState.kind === 'sending' || directActive}
        >
          {sendState.kind === 'sending'
            ? `Uploading ${progress}%`
            : (decision?.mode ?? choice) === 'direct'
              ? 'Get shareable link'
              : 'Get code and link'}
        </Button>
      </div>
      {file && sendState.kind !== 'idle' && (
        <UploadModal
          file={file}
          progress={progress}
          sendState={sendState}
          onCancel={onCancelUpload}
          onTryAgain={onSend}
          onDone={onReset}
          onCopy={(code) => navigator.clipboard.writeText(code)}
          onShare={async (code, filename) => {
            const url = buildShareUrl(code);
            if (navigator.share) {
              try { await navigator.share({ title: 'drop', text: `I sent you a file with drop: ${filename}`, url }); } catch { /* ignore */ }
            } else {
              await navigator.clipboard.writeText(url);
              setLinkCopied(true);
              setTimeout(() => setLinkCopied(false), 1500);
            }
          }}
          onCopyLink={async (code) => {
            await navigator.clipboard.writeText(buildShareUrl(code));
            setLinkCopied(true);
            setTimeout(() => setLinkCopied(false), 1500);
          }}
          linkCopied={linkCopied}
        />
      )}
      {directActive && !modalOpen && (
        <div
          data-testid="live-session-bar"
          className="live-bar"
          style={{ display: 'flex', alignItems: 'center', gap: 12, background: 'var(--drop-accent-wash-bg)', border: '1px solid var(--drop-accent-line)', borderRadius: 14, padding: '12px 14px' }}
        >
          <span style={{ width: 10, height: 10, borderRadius: 5, background: 'var(--drop-accent)', flexShrink: 0 }} />
          <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
            <Text as="span" style={{ fontSize: 14, fontWeight: 600 }}>
              {direct.directSendState.kind === 'done'
                ? 'Direct send finished'
                : direct.directSendState.kind === 'error'
                  ? 'Direct send stopped'
                  : 'Direct send live'}
              {directCode && directCode !== 'live' ? ` · ${directCode}` : ''}
            </Text>
            <Text as="span" style={{ fontSize: 12, color: 'var(--drop-muted)' }}>
              {direct.directSendState.kind === 'active' ? (
                directPercent !== null && directPercent > 0 ? (
                  <>
                    <AnimatedNumber value={directPercent} format={formatPercent} />
                    {' sent. The link stands inside.'}
                  </>
                ) : (
                  'Waiting. Keep this tab open.'
                )
              ) : (
                'Open it to see the result.'
              )}
            </Text>
          </div>
          <Button
            label="Reopen"
            variant="primary"
            className="live-bar-reopen" style={{ height: 48, borderRadius: 10, background: 'var(--drop-accent)', color: 'var(--drop-on-accent)', border: 'none', padding: '0 18px', fontWeight: 600, flexShrink: 0 }}
            onClick={() => setHiddenCode(null)}
          >
            Reopen
          </Button>
        </div>
      )}
      {directActive && !modalOpen && direct.directSendState.kind === 'active' && (
        <TabLockChip
          state={deriveTabLock({
            sendKind: 'idle',
            directSendKind: 'active',
            directReceiveKind: 'none',
            receiveDownloading: false,
            directSendPhase: direct.directSendState.phase,
            directSendPercent: direct.directSendState.stats?.percent ?? null,
          })}
        />
      )}
      {files.length > 0 && directActive && modalOpen && (
        <DirectSendModal
          files={files}
          state={direct.directSendState as Exclude<typeof direct.directSendState, { kind: 'idle' }>}
          onCancel={() => {
            setHiddenCode(null);
            direct.cancelDirect();
          }}
          onHide={() => setHiddenCode(directCode)}
          onDone={() => {
            setHiddenCode(null);
            direct.resetDirect();
            onReset();
          }}
        />
      )}
    </section>
  );
}