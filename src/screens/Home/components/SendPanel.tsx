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
import { decideMode, type SendMode } from '../../../lib/mode';
import { ModeSwitch } from './ModeSwitch';
import { DirectSendModal } from './DirectSendModal';
import type { useDirectSend } from '../../../hooks/useDirectSend';

interface SendPanelProps {
  file: File | null;
  setFile: (f: File | null) => void;
  sendState: SendState;
  progress: number;
  onFile: (f: File | null) => void;
  onSend: () => void;
  onCancelUpload: () => void;
  onReset: () => void;
  direct: ReturnType<typeof useDirectSend>;
}

export function SendPanel({ file, setFile, sendState, progress, onFile, onSend, onCancelUpload, onReset, direct }: SendPanelProps) {
  const [helpOpen, setHelpOpen] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);
  const [choice, setChoice] = useState<SendMode | null>(null);
  const decision = file ? decideMode(file.size, choice) : null;
  const directActive = direct.directSendState.kind !== 'idle';
  const primaryStyle: React.CSSProperties = { width: '100%', height: 48, borderRadius: 12, background: '#E03E00', color: '#FFFFFF', border: 'none' };
  const disabledPrimaryStyle: React.CSSProperties = { width: '100%', height: 48, borderRadius: 12, background: '#E5E5E5', color: '#9A9A9A', border: 'none' };

  return (
    <section style={{ background: '#FFFFFF', border: '1px solid #E6E4DF', borderRadius: 20, padding: 28, display: 'flex', flexDirection: 'column', gap: 16, boxShadow: '0 8px 32px rgba(20,20,20,0.08)', minHeight: 0 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <Heading level={2} style={{ fontSize: 15, fontWeight: 600, margin: 0 }}>Send a file</Heading>
        <button type="button" aria-label="What can I send?" onClick={() => setHelpOpen(true)} style={{ width: 22, height: 22, borderRadius: 11, border: '1px solid #E6E4DF', background: '#FFFFFF', color: '#6F6F6F', fontSize: 12, fontWeight: 600, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0 }}>?</button>
      </div>
      {helpOpen && (
        <Dialog isOpen={true} onOpenChange={(open) => { if (!open) setHelpOpen(false); }} width={420} purpose="info" padding={6} style={{ border: 'none', outline: 'none', borderRadius: 20, boxShadow: '0 16px 48px rgba(20,20,20,0.16)' }}>
          <div style={{ position: 'relative', background: '#FFFFFF', border: 'none', outline: 'none', borderRadius: 20, padding: 24, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <button type="button" aria-label="Close" onClick={() => setHelpOpen(false)} style={{ position: 'absolute', top: 12, right: 12, background: 'transparent', border: 'none', cursor: 'pointer', color: '#6F6F6F', padding: 4, borderRadius: 6 }}>
              <CloseIcon />
            </button>
            <Text as="h3" style={{ fontSize: 16, fontWeight: 600, margin: 0, paddingRight: 24 }}>What can I send?</Text>
            <div>
              <Text as="p" style={{ fontSize: 13, fontWeight: 600, margin: '0 0 4px', color: '#141414' }}>Supported</Text>
              <Text as="p" style={{ fontSize: 13, color: '#6F6F6F', margin: 0, lineHeight: 1.5 }}>All file types, no restrictions: documents (PDF, DOC, TXT), images (JPG, PNG, GIF), archives (ZIP, RAR), audio (MP3, WAV), video (MP4, MOV), code and scripts, and anything else. One file per drop. Code mode holds up to 100 MB; Direct mode holds any size, browser to browser, both of you online.</Text>
            </div>
            <div>
              <Text as="p" style={{ fontSize: 13, fontWeight: 600, margin: '0 0 4px', color: '#141414' }}>Not supported</Text>
              <Text as="p" style={{ fontSize: 13, color: '#6F6F6F', margin: 0, lineHeight: 1.5 }}>Folders (zip a folder into one archive first) and multiple files at once (zip them into a single file). Code mode cannot hold files over 100 MB; those go Direct.</Text>
            </div>
            <Text as="p" style={{ fontSize: 12, color: '#6F6F6F', margin: '4px 0 0', lineHeight: 1.5, fontStyle: 'italic' }}>Need to send several files? Zip them into one archive first.</Text>
          </div>
        </Dialog>
      )}
      <Dropzone
        file={file}
        onFile={(f) => {
          setChoice(null);
          onFile(f);
        }}
        onRemove={() => {
          setChoice(null);
          setFile(null);
        }}
      />
      {file && decision && !directActive && sendState.kind === 'idle' && (
        <ModeSwitch decision={decision} onPick={setChoice} />
      )}
      {sendState.kind === 'error' && <Text as="p" style={{ color: '#D32F2F', fontSize: 13, margin: 0 }}>{sendState.message}</Text>}
      <div style={{ marginTop: 'auto', width: '100%', display: 'block' }}>
        <Button
          label={decision?.mode === 'direct' ? 'Get my link' : 'Get my code'}
          variant="primary"
          width="100%"
          style={file && sendState.kind !== 'sending' && !directActive ? primaryStyle : disabledPrimaryStyle}
          onClick={() => {
            openAdLink('send');
            if (file && decision?.mode === 'direct') void direct.startDirect(file);
            else onSend();
          }}
          isDisabled={!file || sendState.kind === 'sending' || directActive}
        >
          {sendState.kind === 'sending'
            ? `Uploading ${progress}%`
            : decision?.mode === 'direct'
              ? 'Get my link'
              : 'Get my code'}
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
      {file && directActive && (
        <DirectSendModal
          file={file}
          state={direct.directSendState as Exclude<typeof direct.directSendState, { kind: 'idle' }>}
          onCancel={direct.cancelDirect}
          onDone={() => {
            direct.resetDirect();
            onReset();
          }}
        />
      )}
    </section>
  );
}