import { useState, useCallback, useRef } from 'react';
import { fetchMeta, downloadFile } from '../lib/api';
import type { DropMeta } from '../lib/api';

export function useReceive() {
  const [codeBoxes, setCodeBoxes] = useState<string[]>(Array(6).fill(''));
  const [receiveError, setReceiveError] = useState<string | null>(null);
  const [receiving, setReceiving] = useState(false);
  const [pendingFile, setPendingFile] = useState<DropMeta | null>(null);
  const [downloading, setDownloading] = useState(false);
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
    const c = fullCode.trim().toUpperCase();
    if (c.length !== 6) {
      setReceiveError('Enter a 6-letter code.');
      return;
    }
    setReceiving(true);
    setReceiveError(null);
    try {
      const meta = await fetchMeta(c);
      setPendingFile(meta);
    } catch {
      setReceiveError('Code not found or expired.');
    } finally {
      setReceiving(false);
    }
  }, [fullCode]);

  const handleDownload = useCallback(async () => {
    if (!pendingFile) return;
    const c = fullCode.trim().toUpperCase();
    setDownloading(true);
    try {
      const blob = await downloadFile(c);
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
  }, [pendingFile, fullCode]);

  const closePending = useCallback(() => {
    if (!downloading) setPendingFile(null);
  }, [downloading]);

  return {
    codeBoxes,
    boxRefs,
    receiveError,
    receiving,
    pendingFile,
    downloading,
    fullCode,
    updateBox,
    handleBoxKeyDown,
    handleBoxPaste,
    handleReceive,
    handleDownload,
    closePending,
    setPendingFile,
  };
}