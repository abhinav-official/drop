import { useState, useCallback, useRef } from 'react';

export type SendState =
  | { kind: 'idle' }
  | { kind: 'sending' }
  | { kind: 'done'; code: string }
  | { kind: 'error'; message: string };

const MAX_BYTES = 100 * 1024 * 1024;

export function useSend(onUploaded?: () => void) {
  const [files, setFiles] = useState<File[]>([]);
  const file = files[0] ?? null;
  const setFile = useCallback((f: File | null) => {
    setFiles(f ? [f] : []);
  }, []);
  const [sendState, setSendState] = useState<SendState>({ kind: 'idle' });
  const [progress, setProgress] = useState(0);
  const xhrRef = useRef<XMLHttpRequest | null>(null);

  const onFiles = useCallback((picked: File[]) => {
    if (picked.length === 0) return;
    // Any size, any count stands picked; the mode switch routes
    // the set. Code carries one file up to MAX_BYTES, Direct
    // carries the whole set at any size.
    setFiles(picked);
    setSendState({ kind: 'idle' });
  }, []);

  const removeFile = useCallback((index: number) => {
    setFiles((prev) => prev.filter((_, i) => i !== index));
    setSendState({ kind: 'idle' });
  }, []);

  const handleSend = useCallback(async () => {
    if (!file) return;
    if (files.length > 1) {
      setSendState({
        kind: 'error',
        message: `Code carries one file. Direct carries the set of ${files.length} files.`,
      });
      return;
    }
    if (file.size > MAX_BYTES) {
      setSendState({
        kind: 'error',
        message: 'Code holds up to 100 MB. This file goes direct.',
      });
      return;
    }
    setSendState({ kind: 'sending' });
    setProgress(0);
    const xhr = new XMLHttpRequest();
    xhrRef.current = xhr;
    xhr.open('POST', '/api/drops');
    xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
    xhr.setRequestHeader('X-File-Name', encodeURIComponent(file.name));
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) setProgress(Math.round((e.loaded / e.total) * 100));
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          const data = JSON.parse(xhr.responseText) as { code: string };
          setSendState({ kind: 'done', code: data.code });
          onUploaded?.();
        } catch {
          setSendState({ kind: 'error', message: 'Upload failed. Please try again.' });
        }
      } else {
        setSendState({ kind: 'error', message: 'Upload failed. Please try again.' });
      }
    };
    xhr.onerror = () => setSendState({ kind: 'error', message: 'Upload failed. Please try again.' });
    xhr.onabort = () => setSendState({ kind: 'idle' });
    xhr.send(file);
  }, [file, files.length, onUploaded]);

  const cancelUpload = useCallback(() => {
    xhrRef.current?.abort();
    xhrRef.current = null;
  }, []);

  const reset = useCallback(() => {
    setFiles([]);
    setSendState({ kind: 'idle' });
    setProgress(0);
  }, []);

  return { file, files, setFile, setFiles, sendState, progress, onFiles, removeFile, handleSend, cancelUpload, reset };
}