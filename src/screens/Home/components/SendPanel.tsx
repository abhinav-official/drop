import { useState } from 'react';
import { Heading } from '@astryxdesign/core/Heading';
import { Text } from '@astryxdesign/core/Text';
import { Button } from '@astryxdesign/core/Button';
import { Dialog } from '@astryxdesign/core/Dialog';
import { Dropzone } from './Dropzone';
import { CloseIcon } from './BrandMark';
import type { SendState } from '../../../hooks/useSend';
import { UploadModal } from './UploadModal';
import { buildShareUrl } from '../../../lib/share';
import { openAdLink } from '../../../lib/ads';
import { decideModeForFiles, type SendMode } from '../../../lib/mode';
import { ModeSwitch } from './ModeSwitch';
import { DirectSendModal } from './DirectSendModal';
import { AnimatedNumber } from './AnimatedNumber';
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
  const [helpOpen, setHelpOpen] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);
  const [choice, setChoice] = useState<SendMode | null>(null);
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
  const primaryStyle: React.CSSProperties = { width: '100%', height: 48, borderRadius: 12, background: '#E03E00', color: '#FFFFFF', border: 'none' };
  const disabledPrimaryStyle: React.CSSProperties = { width: '100%', height: 48, borderRadius: 12, background: '#E5E5E5', color: '#9A9A9A', border: 'none' };

  return (
    <section className="drop-panel drop-panel--send" style={{ background: '#FFFFFF', border: '1px solid #E6E4DF', borderRadius: 20, padding: 28, display: 'flex', flexDirection: 'column', gap: 16, boxShadow: '0 8px 32px rgba(20,20,20,0.08)', minHeight: 0 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <Heading level={2} style={{ fontSize: 15, fontWeight: 600, margin: 0 }}>Send files</Heading>
        <button type="button" onClick={() => setHelpOpen(true)} className="icon-btn" style={{ minHeight: 44, border: 'none', background: 'transparent', color: '#E03E00', fontSize: 13, fontWeight: 600, cursor: 'pointer', padding: '0 4px' }}>What can I send?</button>
      </div>
      {helpOpen && (
        <Dialog isOpen={true} onOpenChange={(open) => { if (!open) setHelpOpen(false); }} width={420} maxHeight="calc(100dvh - 32px)" purpose="info" padding={0} style={{ border: 'none', outline: 'none', borderRadius: 20, boxShadow: '0 16px 48px rgba(20,20,20,0.16)' }}>
          <div className="dialog-scroll" style={{ position: 'relative', background: '#FFFFFF', border: 'none', outline: 'none', borderRadius: 20, padding: 24, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <button type="button" aria-label="Close" onClick={() => setHelpOpen(false)} className="modal-close" style={{ position: 'absolute', top: 8, right: 8, background: '#F5F3EF', border: 'none', cursor: 'pointer', color: '#141414', padding: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <CloseIcon />
            </button>
            <Text as="h3" style={{ fontSize: 16, fontWeight: 600, margin: 0, paddingRight: 24 }}>What can I send?</Text>
            <div>
              <Text as="p" style={{ fontSize: 13, fontWeight: 600, margin: '0 0 4px', color: '#141414' }}>Supported</Text>
              <Text as="p" style={{ fontSize: 13, color: '#6F6F6F', margin: 0, lineHeight: 1.5 }}>All file types, no restrictions: documents (PDF, DOC, TXT), images (JPG, PNG, GIF), archives (ZIP, RAR), audio (MP3, WAV), video (MP4, MOV), code and scripts, and anything else. Code mode carries one file up to 100 MB. Direct mode carries many files in one go, any size, browser to browser, both of you online.</Text>
            </div>
            <div>
              <Text as="p" style={{ fontSize: 13, fontWeight: 600, margin: '0 0 4px', color: '#141414' }}>Not supported</Text>
              <Text as="p" style={{ fontSize: 13, color: '#6F6F6F', margin: 0, lineHeight: 1.5 }}>Folders (zip a folder into one archive first). Code mode cannot hold many files or files over 100 MB; those go Direct.</Text>
            </div>
            <Text as="p" style={{ fontSize: 12, color: '#6F6F6F', margin: '4px 0 0', lineHeight: 1.5, fontStyle: 'italic' }}>Sending a whole shoot? Pick every file at once and go Direct.</Text>
          </div>
        </Dialog>
      )}
      <Dropzone
        files={files}
        onFiles={(picked) => {
          setChoice(null);
          onFiles(picked);
        }}
        onRemove={(index) => {
          setChoice(null);
          onRemoveFile(index);
        }}
        onClear={() => {
          setChoice(null);
          setFiles([]);
        }}
      />
      {file && decision && !directActive && sendState.kind === 'idle' && (
        <ModeSwitch decision={decision} onPick={setChoice} />
      )}
      {sendState.kind === 'error' && <Text as="p" style={{ color: '#D32F2F', fontSize: 13, margin: 0 }}>{sendState.message}</Text>}
      <div style={{ marginTop: 'auto', width: '100%', display: 'block' }}>
        <Button
          label={decision?.mode === 'direct' ? 'Get my private link' : 'Get my code'}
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
            : decision?.mode === 'direct'
              ? 'Get my private link'
              : 'Get my code'}
        </Button>
        <Text as="p" style={{ fontSize: 12, color: '#555555', margin: '8px 0 0', textAlign: 'center', lineHeight: 1.5 }}>
          Free with ads. This button may open one ad tab, once per visit. Your transfer stays on this tab.
        </Text>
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
          style={{ display: 'flex', alignItems: 'center', gap: 12, background: '#FFF3EC', border: '1px solid #F5D9C8', borderRadius: 14, padding: '12px 14px' }}
        >
          <span style={{ width: 10, height: 10, borderRadius: 5, background: '#E03E00', flexShrink: 0 }} />
          <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
            <Text as="span" style={{ fontSize: 14, fontWeight: 600 }}>
              {direct.directSendState.kind === 'done'
                ? 'Direct send finished'
                : direct.directSendState.kind === 'error'
                  ? 'Direct send stopped'
                  : 'Direct send live'}
              {directCode && directCode !== 'live' ? ` · ${directCode}` : ''}
            </Text>
            <Text as="span" style={{ fontSize: 12, color: '#6F6F6F' }}>
              {direct.directSendState.kind === 'active' ? (
                directPercent !== null && directPercent > 0 ? (
                  <>
                    <AnimatedNumber value={directPercent} format={formatPercent} />
                    {' sent. The link stands inside.'}
                  </>
                ) : (
                  'Waiting for the receiver. The link stands inside.'
                )
              ) : (
                'Open it to see the result.'
              )}
            </Text>
          </div>
          <Button
            label="Reopen"
            variant="primary"
            className="live-bar-reopen" style={{ height: 48, borderRadius: 10, background: '#E03E00', color: '#FFFFFF', border: 'none', padding: '0 18px', fontWeight: 600, flexShrink: 0 }}
            onClick={() => setHiddenCode(null)}
          >
            Reopen
          </Button>
        </div>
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