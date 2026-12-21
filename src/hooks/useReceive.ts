import { useState, useCallback, useRef } from 'react';
import { fetchMeta } from '../lib/api';
import type { DropMeta } from '../lib/api';
import { parseReceiveInput } from '../lib/receive-input';

export function useReceive() {
  const [codeBoxes, setCodeBoxes] = useState<string[]>(Array(6).fill(''));
  const [receiveInput, setReceiveInput] = useState('');
  const detected = receiveInput.trim() ? parseReceiveInput(receiveInput) : null;
  const [receiveError, setReceiveError] = useState<string | null>(null);
  const [receiving, setReceiving] = useState(false);
  const [pendingFile, setPendingFile] = useState<DropMeta | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [downloadState, setDownloadState] = useState<'idle' | 'downloading' | 'done'>('idle');
  const [downloadProgress, setDownloadProgress] = useState(0);
  const boxRefs = useRef<(HTMLInputElement | null)[]>([]);

  const fullCode = codeBoxes.join('');

  const updateBox = useCallback((index: number, value: string) => {
    const v = value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 1);
    setCodeBoxes((prev) => {
      const next = [...prev];
      next[index] = v;
      return next;
    });
    if (v && index < 5) boxRefs.current[index + 1]?.focus();
  }, []);

  const handleBoxKeyDown = useCallback((index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !codeBoxes[index] && index > 0) {
      boxRefs.current[index - 1]?.focus();
    }
  }, [codeBoxes]);

  const handleBoxPaste = useCallback((e: React.ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData('text').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
    if (pasted.length === 0) return;
    e.preventDefault();
    setCodeBoxes((prev) => {
      const next = [...prev];
      for (let i = 0; i < 6; i++) next[i] = pasted[i] || '';
      return next;
    });
    const focusIndex = Math.min(pasted.length, 5);
    boxRefs.current[focusIndex]?.focus();
  }, []);

  const handleReceive = useCallback(async () => {
    const parsed = parseReceiveInput(receiveInput || fullCode);
    if (parsed.kind === 'invalid') { setReceiveError(parsed.reason); return; }
    if (parsed.kind === 'direct-link') { const u = new URL(parsed.url); window.location.href = u.pathname + u.hash; window.location.reload(); return; }
    const c = parsed.code;
    setCodeBoxes(c.split(''));
    setReceiving(true);
    setReceiveError(null);
    try {
      const meta = await fetchMeta(c);
      setPendingFile(meta);
    } catch {
      setReceiveError('That code did not work. Check the letters, or ask for a new code. Codes last 24 hours.');
    } finally {
      setReceiving(false);
    }
  }, [fullCode, receiveInput]);

  const handleDownload = useCallback(() => {
    if (!pendingFile) return;
    const c = fullCode.trim().toUpperCase();
    setDownloading(true);
    setDownloadState('downloading');
    setDownloadProgress(0);
    const xhr = new XMLHttpRequest();
    xhr.open('GET', `/api/drops/${c}/file`);
    xhr.responseType = 'blob';
    xhr.onprogress = (e) => {
      if (e.lengthComputable) setDownloadProgress(Math.round((e.loaded / e.total) * 100));
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        const blob = xhr.response as Blob;
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = pendingFile.name || 'file';
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
        setDownloadState('done');
        setTimeout(() => {
          setPendingFile(null);
          setDownloadState('idle');
          setDownloading(false);
        }, 900);
      } else {
        setReceiveError('Download failed. Please try again.');
        setPendingFile(null);
        setDownloadState('idle');
        setDownloading(false);
      }
    };
    xhr.onerror = () => {
      setReceiveError('Download failed. Please try again.');
      setPendingFile(null);
      setDownloadState('idle');
      setDownloading(false);
    };
    xhr.send();
  }, [pendingFile, fullCode]);

  const openWithCode = useCallback(async (code: string) => {
    const c = code.toUpperCase();
    setCodeBoxes(c.split('').concat(Array(6 - c.length).fill('')).slice(0, 6)); setReceiveInput(c);
    setReceiving(true);
    setReceiveError(null);
    try {
      const meta = await fetchMeta(c);
      setPendingFile(meta);
    } catch {
      setReceiveError('That code did not work. Check the letters, or ask for a new code. Codes last 24 hours.');
    } finally {
      setReceiving(false);
    }
  }, []);

  const closePending = useCallback(() => {
    if (!downloading) {
      setPendingFile(null);
      setDownloadState('idle');
    }
  }, [downloading]);

  return {
    receiveInput, setReceiveInput, detected,
    codeBoxes,
    boxRefs,
    receiveError,
    receiving,
    pendingFile,
    downloading,
    downloadState,
    downloadProgress,
    fullCode,
    updateBox,
    handleBoxKeyDown,
    handleBoxPaste,
    handleReceive,
    handleDownload,
    openWithCode,
    closePending,
    setPendingFile,
  };
}