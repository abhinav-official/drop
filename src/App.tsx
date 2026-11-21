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
  const [dragOver, setDragOver] = useState(false);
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
    setDragOver(false);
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

  const primaryStyle: React.CSSProperties = {
    height: 48,
    borderRadius: 12,
    background: '#E03E00',
    color: '#FFFFFF',
    border: 'none',
    opacity: sendState.kind === 'sending' ? 0.6 : 1,
  };

  const disabledPrimaryStyle: React.CSSProperties = {
    ...primaryStyle,
    opacity: 0.35,
  };

  return (
    <div style={styles.root}>
      <div style={styles.center}>
        <header style={styles.header}>
          <Text as="span" style={styles.logo}>drop</Text>
          <Text as="h1" style={styles.headline}>Send any file with a 6-letter code.</Text>
        </header>
        <main className="drop-main" style={styles.main}>
          <section style={styles.panel}>
            {sendState.kind === 'done' ? (
              <div style={styles.codeBlock}>
                <div style={styles.code}>{sendState.code}</div>
                <Button
                  label={copied ? 'Copied' : 'Copy code'}
                  variant="secondary"
                  style={styles.secondaryBtn}
                  onClick={() => copyCode(sendState.code)}
                >
                  {copied ? 'Copied' : 'Copy code'}
                </Button>
                <Text as="p" style={styles.note}>This code works for 24 hours. Then the file deletes itself.</Text>
              </div>
            ) : (
              <>
                <Heading level={2} style={styles.panelTitle}>Send a file</Heading>
                <div
                  className={`dropzone ${dragOver ? 'dragover' : ''}`}
                  style={styles.dropzone}
                  onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
                  onDragLeave={() => setDragOver(false)}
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
                    <div style={styles.fileRow}>
                      <div style={styles.fileInfo}>
                        <Text as="span" style={styles.fileName}>{file.name}</Text>
                        <Text as="span" style={styles.fileSize}>{(file.size / 1024).toFixed(0)} KB</Text>
                      </div>
                      <button
                        type="button"
                        style={styles.removeBtn}
                        onClick={(e) => { e.stopPropagation(); setFile(null); }}
                        aria-label="Remove file"
                      >
                        ×
                      </button>
                    </div>
                  ) : (
                    <Text as="span" style={styles.muted}>Drop a file here or click to choose</Text>
                  )}
                </div>
                {sendState.kind === 'error' && (
                  <Text as="p" style={styles.error}>{sendState.message}</Text>
                )}
                <Button
                  label="Get my code"
                  variant="primary"
                  style={file && sendState.kind !== 'sending' ? primaryStyle : disabledPrimaryStyle}
                  onClick={handleSend}
                  isDisabled={!file || sendState.kind === 'sending'}
                >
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
              controlStyle={{ background: '#FFFFFF', border: '1px solid #E6E4DF', borderRadius: 8 }}
            />
            {receiveError && <Text as="p" style={styles.error}>{receiveError}</Text>}
            <Button
              label="Get my file"
              variant="primary"
              style={code.trim().length === 6 && !receiving ? primaryStyle : disabledPrimaryStyle}
              onClick={handleReceive}
              isDisabled={receiving}
            >
              {receiving ? 'Downloading…' : 'Get my file'}
            </Button>
          </section>
        </main>
      </div>
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  root: {
    minHeight: '100vh',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    background: '#FAFAF8',
    color: '#141414',
    padding: '24px',
    boxSizing: 'border-box',
    fontFamily: 'system-ui, -apple-system, sans-serif',
    backgroundImage: 'radial-gradient(ellipse at center, #FAFAF8 0%, #F2F1ED 100%)',
  },
  center: {
    width: '100%',
    maxWidth: 980,
  },
  header: {
    marginBottom: 24,
  },
  logo: {
    fontSize: 28,
    fontWeight: 700,
    display: 'block',
    lineHeight: 1,
  },
  headline: {
    fontSize: 40,
    fontWeight: 600,
    letterSpacing: '-0.02em',
    lineHeight: 1.1,
    margin: '8px 0 0',
    color: '#141414',
  },
  main: {
    display: 'grid',
    gridTemplateColumns: '1fr 1fr',
    gap: 20,
    alignItems: 'start',
  },
  panel: {
    background: '#FFFFFF',
    border: '1px solid #E6E4DF',
    borderRadius: 16,
    padding: 24,
    display: 'flex',
    flexDirection: 'column',
    gap: 16,
    boxShadow: '0 4px 24px rgba(20,20,20,0.06)',
  },
  panelTitle: {
    fontSize: 15,
    fontWeight: 600,
    margin: 0,
  },
  dropzone: {
    height: 180,
    border: '1px dashed #E6E4DF',
    borderRadius: 12,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    cursor: 'pointer',
    padding: 16,
    background: '#FFFFFF',
    transition: 'border-color 0.15s, background 0.15s',
  },
  muted: {
    color: '#6F6F6F',
    fontSize: 15,
  },
  fileRow: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    width: '100%',
    padding: '10px 12px',
    border: '1px solid #E6E4DF',
    borderRadius: 8,
    background: '#FFFFFF',
  },
  fileInfo: {
    display: 'flex',
    flexDirection: 'column',
    gap: 2,
    minWidth: 0,
  },
  fileName: {
    fontSize: 15,
    fontWeight: 500,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  fileSize: {
    fontSize: 13,
    color: '#6F6F6F',
  },
  removeBtn: {
    background: 'transparent',
    border: 'none',
    fontSize: 20,
    lineHeight: 1,
    cursor: 'pointer',
    color: '#6F6F6F',
    padding: 4,
  },
  codeBlock: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 16,
    padding: '12px 0',
  },
  code: {
    fontSize: 56,
    fontWeight: 700,
    letterSpacing: '0.12em',
    lineHeight: 1,
  },
  secondaryBtn: {
    height: 40,
    borderRadius: 8,
    background: '#FFFFFF',
    color: '#141414',
    border: '1px solid #E6E4DF',
  },
  note: {
    color: '#6F6F6F',
    fontSize: 13,
    textAlign: 'center',
    margin: 0,
  },
  error: {
    color: '#141414',
    fontSize: 13,
    margin: 0,
  },
};