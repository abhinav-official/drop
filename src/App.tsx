import { useState, useRef, useCallback } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Text } from '@astryxdesign/core/Text';
import { Heading } from '@astryxdesign/core/Heading';
import './App.css';

const MAX_BYTES = 100 * 1024 * 1024;

type SendState =
  | { kind: 'idle' }
  | { kind: 'sending' }
  | { kind: 'done'; code: string }
  | { kind: 'error'; message: string };

export default function App() {
  const [file, setFile] = useState<File | null>(null);
  const [sendState, setSendState] = useState<SendState>({ kind: 'idle' });
  const [code, setCode] = useState('');
  const [receiveError, setReceiveError] = useState<string | null>(null);
  const [receiving, setReceiving] = useState(false);
  const [copied, setCopied] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const onFile = useCallback((f: File | null) => {
    if (!f) return;
    if (f.size > MAX_BYTES) {
      setSendState({ kind: 'error', message: 'File is too big. Maximum size is 100 MB.' });
      setFile(null);
      return;
    }
    setFile(f);
    setSendState({ kind: 'idle' });
  }, []);

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    const f = e.dataTransfer.files?.[0] ?? null;
    onFile(f);
  }, [onFile]);

  const handleSend = async () => {
    if (!file) return;
    setSendState({ kind: 'sending' });
    try {
      const res = await fetch('/api/drops', { method: 'POST', body: file, headers: { 'Content-Type': file.type || 'application/octet-stream', 'X-File-Name': encodeURIComponent(file.name) } });
      if (!res.ok) throw new Error('Upload failed');
      const data = await res.json() as { code: string };
      setSendState({ kind: 'done', code: data.code });
    } catch {
      setSendState({ kind: 'error', message: 'Upload failed. Please try again.' });
    }
  };

  const handleReceive = async () => {
    const c = code.trim().toUpperCase();
    if (c.length !== 6) {
      setReceiveError('Enter a 6-letter code.');
      return;
    }
    setReceiving(true);
    setReceiveError(null);
    try {
      const metaRes = await fetch(`/api/drops/${c}`);
      if (!metaRes.ok) throw new Error('not found');
      const fileRes = await fetch(`/api/drops/${c}/file`);
      if (!fileRes.ok) throw new Error('download failed');
      const blob = await fileRes.blob();
      const meta = await metaRes.json() as { name: string };
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = meta.name || 'file';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      setReceiveError('Code not found or expired.');
    } finally {
      setReceiving(false);
    }
  };

  const copyCode = async (c: string) => {
    try {
      await navigator.clipboard.writeText(c);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // ignore
    }
  };

  return (
    <div style={styles.root}>
      <header style={styles.header}>
        <Text as="span" style={styles.logo}>drop</Text>
        <Text as="p" style={styles.tagline}>Send any file with a 6-letter code.</Text>
      </header>
      <main className="drop-main" style={styles.main}>
        <section style={styles.panel}>
          {sendState.kind === 'done' ? (
            <div style={styles.codeBlock}>
              <div style={styles.code}>{sendState.code}</div>
              <Button label={copied ? 'Copied' : 'Copy code'} variant="primary" onClick={() => copyCode(sendState.code)}>
                {copied ? 'Copied' : 'Copy code'}
              </Button>
              <Text as="p" style={styles.note}>This code works for 24 hours. Then the file deletes itself.</Text>
            </div>
          ) : (
            <>
              <Heading level={2} style={styles.panelTitle}>Send a file</Heading>
              <div
                style={styles.dropzone}
                onDragOver={(e) => e.preventDefault()}
                onDrop={handleDrop}
                onClick={() => inputRef.current?.click()}
              >
                <input
                  ref={inputRef}
                  type="file"
                  style={{ display: 'none' }}
                  onChange={(e) => onFile(e.target.files?.[0] ?? null)}
                />
                {file ? (
                  <Text as="span">{file.name} ({Math.round(file.size / 1024)} KB)</Text>
                ) : (
                  <Text as="span" style={styles.muted}>Drop a file here or click to choose</Text>
                )}
              </div>
              {sendState.kind === 'error' && (
                <Text as="p" style={styles.error}>{sendState.message}</Text>
              )}
              <Button label="Get my code" variant="primary" onClick={handleSend} isDisabled={!file || sendState.kind === 'sending'}>
                {sendState.kind === 'sending' ? 'Uploading…' : 'Get my code'}
              </Button>
            </>
          )}
        </section>
        <section style={styles.panel}>
          <Heading level={2} style={styles.panelTitle}>Get a file</Heading>
          <TextInput
            label="Code"
            isLabelHidden
            value={code}
            onChange={(value) => setCode(value)}
            placeholder="ABC123"
          />
          {receiveError && <Text as="p" style={styles.error}>{receiveError}</Text>}
          <Button label="Get my file" variant="primary" onClick={handleReceive} isDisabled={receiving}>
            {receiving ? 'Downloading…' : 'Get my file'}
          </Button>
        </section>
      </main>
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  root: {
    height: '100vh',
    display: 'flex',
    flexDirection: 'column',
    background: '#FAFAF8',
    color: '#141414',
    padding: '24px',
    boxSizing: 'border-box',
    overflow: 'hidden',
    fontFamily: 'system-ui, -apple-system, sans-serif',
  },
  header: {
    marginBottom: '16px',
  },
  logo: {
    fontSize: '20px',
    fontWeight: 600,
    display: 'block',
  },
  tagline: {
    color: '#6F6F6F',
    margin: '4px 0 0',
    fontSize: '14px',
  },
  main: {
    flex: 1,
    display: 'grid',
    gridTemplateColumns: '1fr 1fr',
    gap: '16px',
    minHeight: 0,
  },
  panel: {
    border: '1px solid #E6E4DF',
    borderRadius: '8px',
    padding: '20px',
    display: 'flex',
    flexDirection: 'column',
    gap: '12px',
    overflow: 'hidden',
  },
  panelTitle: {
    fontSize: '16px',
    margin: 0,
  },
  dropzone: {
    flex: 1,
    border: '1px dashed #E6E4DF',
    borderRadius: '8px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    cursor: 'pointer',
    minHeight: '80px',
    padding: '12px',
  },
  muted: {
    color: '#6F6F6F',
  },
  codeBlock: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '16px',
    flex: 1,
  },
  code: {
    fontSize: '64px',
    fontWeight: 700,
    letterSpacing: '4px',
    lineHeight: 1,
  },
  note: {
    color: '#6F6F6F',
    fontSize: '13px',
    textAlign: 'center',
  },
  error: {
    color: '#141414',
    fontSize: '13px',
    margin: 0,
  },
};