import { useState, useCallback } from 'react';
import { uploadFile } from '../lib/api';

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

  const handleSend = useCallback(async () => {
    if (!file) return;
    setSendState({ kind: 'sending' });
    setProgress(0);
    try {
      const data = await uploadFile(file, setProgress);
      setSendState({ kind: 'done', code: data.code });
      onUploaded?.();
    } catch {
      setSendState({ kind: 'error', message: 'Upload failed. Please try again.' });
    }
  }, [file, onUploaded]);

  const reset = useCallback(() => {
    setFile(null);
    setSendState({ kind: 'idle' });
    setProgress(0);
  }, []);

  return { file, setFile, sendState, progress, onFile, handleSend, reset };
}