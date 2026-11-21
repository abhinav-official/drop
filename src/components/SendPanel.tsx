import { Heading } from '@astryxdesign/core/Heading';
import { Text } from '@astryxdesign/core/Text';
import { Button } from '@astryxdesign/core/Button';
import { Dropzone } from './Dropzone';
import { CheckIcon } from './BrandMark';
import type { SendState } from '../hooks/useSend';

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
          <Heading level={2} style={{ fontSize: 15, fontWeight: 600, margin: 0 }}>Send a file</Heading>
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