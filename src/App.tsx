import { useState, useRef, useCallback, useEffect } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Text } from '@astryxdesign/core/Text';
import { Heading } from '@astryxdesign/core/Heading';
import './App.css';

const MAX_BYTES = 100 * 1024 * 1024;

type SendState =
  | { kind: 'idle' }
  | { kind: 'sending' }
  | { kind: 'done'; code: string }
  | { kind: 'error'; message: string };

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function BrandMark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      <rect width="64" height="64" rx="14" fill="#E03E00" />
      <path d="M32 14 C32 14 20 30 20 40 A12 12 0 0 0 44 40 C44 30 32 14 32 14 Z" fill="#FFFFFF" />
    </svg>
  );
}

function UploadIcon() {
  return (
    <svg width="28" height="28" viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false">
      <path d="M12 4v10" stroke="#E03E00" strokeWidth="2" strokeLinecap="round" />
      <path d="M8 8l4-4 4 4" stroke="#E03E00" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M4 17v1a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-1" stroke="#E03E00" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

function FileIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false">
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6z" stroke="#6F6F6F" strokeWidth="1.5" strokeLinejoin="round" />
      <path d="M14 2v6h6" stroke="#6F6F6F" strokeWidth="1.5" strokeLinejoin="round" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg width="28" height="28" viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false">
      <circle cx="12" cy="12" r="10" fill="rgba(224,62,0,0.12)" />
      <path d="M7 12.5l3.5 3.5L17 9" stroke="#E03E00" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export default function App() {
  const [file, setFile] = useState<File | null>(null);
  const [sendState, setSendState] = useState<SendState>({ kind: 'idle' });
  const [progress, setProgress] = useState(0);
  const [codeBoxes, setCodeBoxes] = useState<string[]>(Array(6).fill(''));
  const [receiveError, setReceiveError] = useState<string | null>(null);
  const [receiving, setReceiving] = useState(false);
  const [copied, setCopied] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [hover, setHover] = useState(false);
  const [pendingFile, setPendingFile] = useState<{ name: string; size: number; type: string } | null>(null);
  const [displayCount, setDisplayCount] = useState<number | null>(null);
  const [statsVisible, setStatsVisible] = useState(true);
  const [pulse, setPulse] = useState(false);
  const displayRef = useRef<number | null>(null);
  const reducedMotion = useRef(typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [downloading, setDownloading] = useState(false);
  const dragCounter = useRef(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const boxRefs = useRef<(HTMLInputElement | null)[]>([]);

  const fullCode = codeBoxes.join('');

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
    dragCounter.current = 0;
    setDragOver(false);
    setHover(false);
    const f = e.dataTransfer.files?.[0] ?? null;
    onFile(f);
  }, [onFile]);

  const handleSend = () => {
    if (!file) return;
    setSendState({ kind: 'sending' });
    setProgress(0);
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/drops');
    xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
    xhr.setRequestHeader('X-File-Name', encodeURIComponent(file.name));
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) {
        setProgress(Math.round((e.loaded / e.total) * 100));
      }
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          const data = JSON.parse(xhr.responseText) as { code: string };
          setSendState({ kind: 'done', code: data.code });
          refreshStats();
        } catch {
          setSendState({ kind: 'error', message: 'Upload failed. Please try again.' });
        }
      } else {
        setSendState({ kind: 'error', message: 'Upload failed. Please try again.' });
      }
    };
    xhr.onerror = () => setSendState({ kind: 'error', message: 'Upload failed. Please try again.' });
    xhr.send(file);
  };

  const handleReceive = async () => {
    const c = fullCode.trim().toUpperCase();
    if (c.length !== 6) {
      setReceiveError('Enter a 6-letter code.');
      return;
    }
    setReceiving(true);
    setReceiveError(null);
    try {
      const metaRes = await fetch(`/api/drops/${c}`);
      if (!metaRes.ok) throw new Error('not found');
      const meta = await metaRes.json() as { name: string; size: number; type: string };
      setPendingFile({ name: meta.name || 'file', size: meta.size, type: meta.type });
    } catch {
      setReceiveError('Code not found or expired.');
    } finally {
      setReceiving(false);
    }
  };

  const handleDownload = async () => {
    if (!pendingFile) return;
    const c = fullCode.trim().toUpperCase();
    setDownloading(true);
    try {
      const fileRes = await fetch(`/api/drops/${c}/file`);
      if (!fileRes.ok) throw new Error('download failed');
      const blob = await fileRes.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = pendingFile.name || 'file';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setPendingFile(null);
    } catch {
      setReceiveError('Download failed. Please try again.');
      setPendingFile(null);
    } finally {
      setDownloading(false);
    }
  };

  useEffect(() => {
    if (!pendingFile) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPendingFile(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pendingFile]);

  const copyCode = async (c: string) => {
    try {
      await navigator.clipboard.writeText(c);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // ignore
    }
  };

  const resetSend = () => {
    setFile(null);
    setSendState({ kind: 'idle' });
    setProgress(0);
  };

  const updateBox = (index: number, value: string) => {
    const v = value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 1);
    setCodeBoxes((prev) => {
      const next = [...prev];
      next[index] = v;
      return next;
    });
    if (v && index < 5) {
      boxRefs.current[index + 1]?.focus();
    }
  };

  const handleBoxKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !codeBoxes[index] && index > 0) {
      boxRefs.current[index - 1]?.focus();
    }
  };

  const handleBoxPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData('text').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
    if (pasted.length === 0) return;
    e.preventDefault();
    setCodeBoxes((prev) => {
      const next = [...prev];
      for (let i = 0; i < 6; i++) {
        next[i] = pasted[i] || '';
      }
      return next;
    });
    const focusIndex = Math.min(pasted.length, 5);
    boxRefs.current[focusIndex]?.focus();
  };

  const saveSeen = useCallback((n: number) => {
    try { localStorage.setItem('drop:seenCount', String(n)); } catch { /* ignore */ }
  }, []);

  const refreshStats = useCallback(async () => {
    try {
      const res = await fetch('/api/stats');
      if (!res.ok) throw new Error('fail');
      const data = await res.json() as { count: number };
      const serverCount = data.count;
      let stored: number | null = null;
      try {
        const raw = localStorage.getItem('drop:seenCount');
        if (raw !== null) {
          const n = parseInt(raw, 10);
          if (!Number.isNaN(n)) stored = n;
        }
      } catch { /* ignore */ }
      const firstVisit = stored === null;
      const target = Math.max(serverCount, firstVisit ? 0 : (stored as number));
      const hadDisplay = displayRef.current !== null;
      let start: number;
      if (hadDisplay) {
        start = displayRef.current as number;
      } else if (firstVisit) {
        start = serverCount - 12;
      } else {
        start = stored as number;
      }
      if (reducedMotion.current || target <= start) {
        setDisplayCount(target);
        displayRef.current = target;
        saveSeen(target);
        setStatsVisible(true);
        return;
      }
      const from = start;
      const duration = 1200;
      const t0 = performance.now();
      const step = (now: number) => {
        const t = Math.min(1, (now - t0) / duration);
        const eased = 1 - Math.pow(1 - t, 3);
        const val = Math.round(from + (target - from) * eased);
        setDisplayCount(val);
        displayRef.current = val;
        if (t < 1) {
          requestAnimationFrame(step);
        } else {
          setDisplayCount(target);
          displayRef.current = target;
          saveSeen(target);
          if (hadDisplay) {
            setPulse(true);
            setTimeout(() => setPulse(false), 400);
          }
        }
      };
      requestAnimationFrame(step);
      setStatsVisible(true);
    } catch {
      if (displayRef.current === null) setStatsVisible(false);
    }
  }, [saveSeen]);

  useEffect(() => {
    refreshStats();
    const id = setInterval(refreshStats, 45000);
    return () => clearInterval(id);
  }, [refreshStats]);

  const primaryStyle: React.CSSProperties = {
    width: '100%',
    height: 48,
    borderRadius: 12,
    background: '#E03E00',
    color: '#FFFFFF',
    border: 'none',
  };

  const disabledPrimaryStyle: React.CSSProperties = {
    width: '100%',
    height: 48,
    borderRadius: 12,
    background: '#E5E5E5',
    color: '#9A9A9A',
    border: 'none',
  };

  return (
    <div style={styles.root}>
      <div aria-hidden="true" className="tiles" style={styles.tiles}>
        <span style={{ ...styles.tile, top: '12%', left: '6%', transform: 'rotate(-8deg)' }}>.pdf</span>
        <span style={{ ...styles.tile, top: '22%', right: '8%', transform: 'rotate(6deg)' }}>.jpg</span>
        <span style={{ ...styles.tile, bottom: '18%', left: '10%', transform: 'rotate(4deg)' }}>.zip</span>
        <span style={{ ...styles.tile, bottom: '12%', right: '6%', transform: 'rotate(-5deg)' }}>.mp4</span>
      </div>
      <div style={styles.center}>
        <header style={styles.header} className="anim-in">
          <div style={styles.brandRow}>
            <BrandMark size={28} />
            <Text as="span" style={styles.logo}>drop</Text>
          </div>
          <Text as="h1" style={styles.headline}>Send any file with a 6-letter code.</Text>
          <Text as="p" style={styles.subhead}>No accounts. No links to lose. It deletes itself in 24 hours.</Text>
        </header>
        <main className="drop-main" style={styles.main}>
          <section style={styles.panel} className="anim-in anim-delay-1">
            {sendState.kind === 'done' ? (
              <div style={styles.codeBlock}>
                <div style={styles.checkCircle}><CheckIcon /></div>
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
                <Button
                  label="Send another file"
                  variant="secondary"
                  style={styles.secondaryBtn}
                  onClick={resetSend}
                >
                  Send another file
                </Button>
              </div>
            ) : (
              <>
                <Heading level={2} style={styles.panelTitle}>Send a file</Heading>
                <div
                  className={`dropzone ${dragOver ? 'dragover' : ''}`}
                  style={{
                    ...styles.dropzone,
                    border: dragOver ? '2px solid #E03E00' : (hover ? '1px solid #141414' : '1px dashed #E6E4DF'),
                    background: dragOver ? 'rgba(224,62,0,0.08)' : '#FFFFFF',
                    transform: dragOver ? 'scale(1.01)' : 'scale(1)',
                  }}
                  onMouseEnter={() => setHover(true)}
                  onMouseLeave={() => setHover(false)}
                  onDragEnter={(e) => { e.preventDefault(); dragCounter.current += 1; setDragOver(true); }}
                  onDragOver={(e) => { e.preventDefault(); }}
                  onDragLeave={(e) => { e.preventDefault(); dragCounter.current -= 1; if (dragCounter.current <= 0) { dragCounter.current = 0; setDragOver(false); } }}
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
                      <FileIcon />
                      <div style={styles.fileInfo}>
                        <Text as="span" style={styles.fileName}>{file.name}</Text>
                        <Text as="span" style={styles.fileSize}>{formatSize(file.size)}</Text>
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
                    <div style={styles.dropContent}>
                      <div style={{ ...styles.uploadCircle, background: dragOver ? 'rgba(224,62,0,0.22)' : 'rgba(224,62,0,0.10)' }}><UploadIcon /></div>
                      <Text as="span" style={styles.dropMain}>{dragOver ? 'Drop it here' : 'Drag your file here'}</Text>
                      <Text as="span" style={styles.dropSub}>or click to browse, up to 100 MB</Text>
                    </div>
                  )}
                </div>
                {sendState.kind === 'error' && (
                  <Text as="p" style={styles.error}>{sendState.message}</Text>
                )}
                {sendState.kind === 'sending' && (
                  <div style={styles.progressWrap}>
                    <div style={styles.progressBar}>
                      <div style={{ ...styles.progressFill, width: `${progress}%` }} />
                    </div>
                    <Text as="span" style={styles.progressText}>{progress}%</Text>
                  </div>
                )}
                <div style={styles.btnRow}>
                  <Button
                    label="Get my code"
                    variant="primary"
                    width="100%"
                    style={file && sendState.kind !== 'sending' ? primaryStyle : disabledPrimaryStyle}
                    onClick={handleSend}
                    isDisabled={!file || sendState.kind === 'sending'}
                  >
                    {sendState.kind === 'sending' ? `Uploading ${progress}%` : 'Get my code'}
                  </Button>
                </div>
              </>
            )}
          </section>
          <section style={styles.panel} className="anim-in anim-delay-2">
            <Heading level={2} style={styles.panelTitle}>Get a file</Heading>
            <div style={styles.codeBoxes}>
              {codeBoxes.map((v, i) => (
                <input
                  key={i}
                  ref={(el) => { boxRefs.current[i] = el; }}
                  className="code-box"
                  type="text"
                  inputMode="text"
                  autoComplete="one-time-code"
                  maxLength={1}
                  value={v}
                  onChange={(e) => updateBox(i, e.target.value)}
                  onKeyDown={(e) => handleBoxKeyDown(i, e)}
                  onPaste={handleBoxPaste}
                  aria-label={`Code character ${i + 1}`}
                  style={styles.codeBox}
                />
              ))}
            </div>
            <Text as="p" style={styles.codeHint}>Codes work for 24 hours from when the file was sent.</Text>
            {receiveError && <Text as="p" style={styles.error}>{receiveError}</Text>}
            <div style={styles.btnRow}>
              <Button
                label="Get my file"
                variant="primary"
                width="100%"
                style={fullCode.trim().length === 6 && !receiving ? primaryStyle : disabledPrimaryStyle}
                onClick={handleReceive}
                isDisabled={receiving}
              >
                {receiving ? 'Downloading…' : 'Get my file'}
              </Button>
            </div>
          </section>
        </main>
        {statsVisible && displayCount !== null && (
          <div style={styles.counterBlock} className="anim-in anim-delay-3">
            <div
              className={pulse ? 'pulse' : ''}
              style={{ ...styles.counterNumber, fontVariantNumeric: 'tabular-nums' }}
            >
              {displayCount.toLocaleString('en-US')}
            </div>
            <div style={styles.counterLabelRow}>
              <span style={styles.liveDot} className="live-dot" />
              <Text as="span" style={styles.counterLabel}>files transferred</Text>
            </div>
          </div>
        )}
        <div style={styles.trustRow} className="anim-in anim-delay-3">
          <span>No account needed</span>
          <span style={styles.dot}>·</span>
          <span>Deletes in 24 hours</span>
          <span style={styles.dot}>·</span>
          <span>Up to 100 MB free</span>
        </div>
      </div>
      <div aria-hidden="true" className="watermark" style={styles.watermark}>
        <BrandMark size={220} />
      </div>
      {pendingFile && (
        <div
          style={styles.modalBackdrop}
          onClick={() => { if (!downloading) setPendingFile(null); }}
        >
          <div style={styles.modalCard} onClick={(e) => e.stopPropagation()}>
            <div style={styles.modalIcon}><FileIcon /></div>
            <Text as="h2" style={styles.modalTitle}>{pendingFile.name}</Text>
            <Text as="p" style={styles.modalMeta}>
              {formatSize(pendingFile.size)}{pendingFile.type ? ` · ${pendingFile.type}` : ''}
            </Text>
            <Text as="p" style={styles.modalNote}>This file deletes itself 24 hours after it was sent.</Text>
            <div style={styles.modalActions}>
              <Button
                label="Cancel"
                variant="secondary"
                style={styles.secondaryBtn}
                onClick={() => setPendingFile(null)}
                isDisabled={downloading}
              >
                Cancel
              </Button>
              <Button
                label="Download"
                variant="primary"
                width="100%"
                style={downloading ? disabledPrimaryStyle : primaryStyle}
                onClick={handleDownload}
                isDisabled={downloading}
              >
                {downloading ? 'Downloading…' : 'Download'}
              </Button>
            </div>
          </div>
        </div>
      )}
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
    position: 'relative',
    overflow: 'hidden',
    backgroundImage: 'radial-gradient(ellipse at 30% 20%, rgba(224,62,0,0.08) 0%, transparent 55%), radial-gradient(ellipse at 70% 80%, rgba(255,180,80,0.10) 0%, transparent 60%), radial-gradient(ellipse at center, #FAFAF8 0%, #F2F1ED 100%)',
  },
  tiles: {
    position: 'absolute',
    inset: 0,
    pointerEvents: 'none',
    zIndex: 0,
  },
  tile: {
    position: 'absolute',
    background: '#FFFFFF',
    border: '1px solid #E6E4DF',
    borderRadius: 8,
    padding: '6px 12px',
    fontSize: 12,
    color: '#6F6F6F',
    opacity: 0.5,
    boxShadow: '0 2px 8px rgba(20,20,20,0.04)',
  },
  center: {
    width: '100%',
    maxWidth: 980,
    position: 'relative',
    zIndex: 1,
  },
  header: {
    marginBottom: 24,
  },
  brandRow: {
    display: 'flex',
    alignItems: 'center',
    gap: 10,
    marginBottom: 8,
  },
  logo: {
    fontSize: 28,
    fontWeight: 700,
    display: 'block',
    lineHeight: 1,
    letterSpacing: '-0.01em',
  },
  headline: {
    fontSize: 40,
    fontWeight: 600,
    letterSpacing: '-0.02em',
    lineHeight: 1.1,
    margin: '8px 0 0',
    color: '#141414',
  },
  subhead: {
    fontSize: 17,
    color: '#6F6F6F',
    margin: '10px 0 0',
    lineHeight: 1.4,
  },
  main: {
    display: 'grid',
    gridTemplateColumns: '1fr 1fr',
    gap: 20,
    alignItems: 'stretch',
  },
  panel: {
    background: '#FFFFFF',
    border: '1px solid #E6E4DF',
    borderRadius: 20,
    padding: 28,
    display: 'flex',
    flexDirection: 'column',
    gap: 16,
    boxShadow: '0 8px 32px rgba(20,20,20,0.08)',
    minHeight: 0,
  },
  panelTitle: {
    fontSize: 15,
    fontWeight: 600,
    margin: 0,
  },
  dropzone: {
    minHeight: 180,
    border: '1px dashed #E6E4DF',
    borderRadius: 12,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    cursor: 'pointer',
    padding: 20,
    background: '#FFFFFF',
    transition: 'border-color 0.15s, background 0.15s, transform 0.15s',
  },
  dropContent: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: 10,
  },
  uploadCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    background: 'rgba(224,62,0,0.10)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  },
  dropMain: {
    fontSize: 16,
    fontWeight: 600,
    color: '#141414',
  },
  dropSub: {
    fontSize: 13,
    color: '#6F6F6F',
  },
  muted: {
    color: '#6F6F6F',
    fontSize: 15,
  },
  fileRow: {
    display: 'flex',
    alignItems: 'center',
    gap: 12,
    width: '100%',
    padding: '12px 14px',
    border: '1px solid #E6E4DF',
    borderRadius: 10,
    background: '#FFFFFF',
  },
  fileInfo: {
    display: 'flex',
    flexDirection: 'column',
    gap: 2,
    minWidth: 0,
    flex: 1,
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
  btnRow: {
    marginTop: 'auto',
    width: '100%',
    display: 'block',
  },
  progressWrap: {
    display: 'flex',
    alignItems: 'center',
    gap: 12,
  },
  progressBar: {
    flex: 1,
    height: 6,
    borderRadius: 3,
    background: '#F0F0F0',
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    background: '#E03E00',
    borderRadius: 3,
    transition: 'width 0.15s',
  },
  progressText: {
    fontSize: 13,
    color: '#6F6F6F',
    minWidth: 36,
    textAlign: 'right',
  },
  codeBoxes: {
    display: 'flex',
    gap: 8,
    justifyContent: 'center',
  },
  codeBox: {
    width: 48,
    height: 56,
    border: '1px solid #E6E4DF',
    borderRadius: 8,
    textAlign: 'center',
    fontSize: 24,
    fontWeight: 600,
    letterSpacing: '0.05em',
    textTransform: 'uppercase',
    background: '#FFFFFF',
    color: '#141414',
    outline: 'none',
  },
  codeBlock: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 16,
    padding: '8px 0',
    flex: 1,
  },
  checkCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    background: 'rgba(224,62,0,0.10)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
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
    color: '#D32F2F',
    fontSize: 13,
    margin: 0,
  },
  codeHint: {
    color: '#6F6F6F',
    fontSize: 13,
    margin: 0,
    textAlign: 'center',
  },
  trustRow: {
    marginTop: 24,
    display: 'flex',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
    color: '#6F6F6F',
    fontSize: 13,
  },
  dot: {
    color: '#BFBFBF',
  },
  watermark: {
    position: 'absolute',
    right: -40,
    bottom: -40,
    opacity: 0.04,
    pointerEvents: 'none',
    zIndex: 0,
  },
  modalBackdrop: {
    position: 'fixed',
    inset: 0,
    background: 'rgba(20,20,20,0.4)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 10,
    padding: 24,
  },
  modalCard: {
    background: '#FFFFFF',
    borderRadius: 20,
    padding: 28,
    width: '100%',
    maxWidth: 420,
    boxShadow: '0 16px 48px rgba(20,20,20,0.16)',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: 12,
    textAlign: 'center',
  },
  modalIcon: {
    width: 48,
    height: 48,
    borderRadius: 24,
    background: 'rgba(224,62,0,0.10)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: 600,
    margin: 0,
    wordBreak: 'break-word',
  },
  modalMeta: {
    fontSize: 13,
    color: '#6F6F6F',
    margin: 0,
  },
  modalNote: {
    fontSize: 13,
    color: '#6F6F6F',
    margin: 0,
  },
  modalActions: {
    display: 'flex',
    gap: 12,
    width: '100%',
    marginTop: 8,
  },
  counterBlock: {
    marginTop: 28,
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: 6,
  },
  counterNumber: {
    fontSize: 52,
    fontWeight: 700,
    lineHeight: 1,
    color: '#141414',
  },
  counterLabelRow: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
  },
  liveDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    background: '#2E9E5B',
    display: 'inline-block',
  },
  counterLabel: {
    fontSize: 13,
    color: '#6F6F6F',
  },
};