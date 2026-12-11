import { useState, useCallback, useRef } from 'react';

export type SendState =
  | { kind: 'idle' }
  | { kind: 'sending' }
  | { kind: 'done'; code: string }
  | { kind: 'error'; message: string };

const MAX_BYTES = 100 * 1024 * 1024;

export function useSend(onUploaded?: () => void) {
  const [file, setFile] = useState<File | null>(null);
  const [sendState, setSendState] = useState<SendState>({ kind: 'idle' });
  const [progress, setProgress] = useState(0);
  const xhrRef = useRef<XMLHttpRequest | null>(null);

  const onFile = useCallback((f: File | null) => {
    if (!f) return;
    // Any size stands picked; the mode switch (S6) routes it. Code
    // mode holds up to MAX_BYTES, Direct holds any size.
    setFile(f);
    setSendState({ kind: 'idle' });
  }, []);

  const handleSend = useCallback(async () => {
    if (!file) return;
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
  }, [file, onUploaded]);

  const cancelUpload = useCallback(() => {
    xhrRef.current?.abort();
    xhrRef.current = null;
  }, []);

  const reset = useCallback(() => {
    setFile(null);
    setSendState({ kind: 'idle' });
    setProgress(0);
  }, []);

  return { file, setFile, sendState, progress, onFile, handleSend, cancelUpload, reset };
}