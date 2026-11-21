import { useState } from 'react';
import { Heading } from '@astryxdesign/core/Heading';
import { Text } from '@astryxdesign/core/Text';
import { Button } from '@astryxdesign/core/Button';
import { Dialog } from '@astryxdesign/core/Dialog';
import { Dropzone } from './Dropzone';
import { CheckIcon, CloseIcon } from './BrandMark';
import type { SendState } from '../../../hooks/useSend';

interface SendPanelProps {
  file: File | null;
  setFile: (f: File | null) => void;
  sendState: SendState;
  progress: number;
  onFile: (f: File | null) => void;
  onSend: () => void;
  onReset: () => void;
}

export function SendPanel({ file, setFile, sendState, progress, onFile, onSend, onReset }: SendPanelProps) {
  const [helpOpen, setHelpOpen] = useState(false);
  const primaryStyle: React.CSSProperties = { width: '100%', height: 48, borderRadius: 12, background: '#E03E00', color: '#FFFFFF', border: 'none' };
  const disabledPrimaryStyle: React.CSSProperties = { width: '100%', height: 48, borderRadius: 12, background: '#E5E5E5', color: '#9A9A9A', border: 'none' };

  return (
    <section style={{ background: '#FFFFFF', border: '1px solid #E6E4DF', borderRadius: 20, padding: 28, display: 'flex', flexDirection: 'column', gap: 16, boxShadow: '0 8px 32px rgba(20,20,20,0.08)', minHeight: 0 }}>
      {sendState.kind === 'done' ? (
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 16, padding: '8px 0', flex: 1 }}>
          <div style={{ width: 56, height: 56, borderRadius: 28, background: 'rgba(224,62,0,0.10)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <CheckIcon />
          </div>
          <div style={{ fontSize: 56, fontWeight: 700, letterSpacing: '0.12em', lineHeight: 1 }}>{sendState.code}</div>
          <Button label="Copy code" variant="secondary" style={{ height: 40, borderRadius: 8, background: '#FFFFFF', color: '#141414', border: '1px solid #E6E4DF' }} onClick={() => navigator.clipboard.writeText(sendState.code)}>
            Copy code
          </Button>
          <Text as="p" style={{ color: '#6F6F6F', fontSize: 13, textAlign: 'center', margin: 0 }}>This code works for 24 hours. Then the file deletes itself.</Text>
          <Button label="Send another file" variant="secondary" style={{ height: 40, borderRadius: 8, background: '#FFFFFF', color: '#141414', border: '1px solid #E6E4DF' }} onClick={onReset}>
            Send another file
          </Button>
        </div>
      ) : (
        <>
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
                  <Text as="p" style={{ fontSize: 13, color: '#6F6F6F', margin: 0, lineHeight: 1.5 }}>All file types, no restrictions: documents (PDF, DOC, TXT), images (JPG, PNG, GIF), archives (ZIP, RAR), audio (MP3, WAV), video (MP4, MOV), code and scripts, and anything else. One file per drop, up to 100 MB.</Text>
                </div>
                <div>
                  <Text as="p" style={{ fontSize: 13, fontWeight: 600, margin: '0 0 4px', color: '#141414' }}>Not supported</Text>
                  <Text as="p" style={{ fontSize: 13, color: '#6F6F6F', margin: 0, lineHeight: 1.5 }}>Files over 100 MB, folders (zip a folder into one archive first), and multiple files at once (zip them into a single file).</Text>
                </div>
                <Text as="p" style={{ fontSize: 12, color: '#6F6F6F', margin: '4px 0 0', lineHeight: 1.5, fontStyle: 'italic' }}>Need to send several files? Zip them into one archive, it counts as a single file up to 100 MB.</Text>
              </div>
            </Dialog>
          )}
          <Dropzone file={file} onFile={onFile} onRemove={() => setFile(null)} />
          {sendState.kind === 'error' && <Text as="p" style={{ color: '#D32F2F', fontSize: 13, margin: 0 }}>{sendState.message}</Text>}
          {sendState.kind === 'sending' && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <div style={{ flex: 1, height: 6, borderRadius: 3, background: '#F0F0F0', overflow: 'hidden' }}>
                <div style={{ height: '100%', background: '#E03E00', borderRadius: 3, transition: 'width 0.15s', width: `${progress}%` }} />
              </div>
              <Text as="span" style={{ fontSize: 13, color: '#6F6F6F', minWidth: 36, textAlign: 'right' }}>{progress}%</Text>
            </div>
          )}
          <div style={{ marginTop: 'auto', width: '100%', display: 'block' }}>
            <Button
              label="Get my code"
              variant="primary"
              width="100%"
              style={file && sendState.kind !== 'sending' ? primaryStyle : disabledPrimaryStyle}
              onClick={onSend}
              isDisabled={!file || sendState.kind === 'sending'}
            >
              {sendState.kind === 'sending' ? `Uploading ${progress}%` : 'Get my code'}
            </Button>
          </div>
        </>
      )}
    </section>
  );
}