import { useState, useEffect } from 'react';
import { Dialog } from '@astryxdesign/core/Dialog';
import { Text } from '@astryxdesign/core/Text';
import { Button } from '@astryxdesign/core/Button';
import { FileIcon, CloseIcon, ClockIcon } from './BrandMark';
import { formatSize } from '../../../lib/format';
import type { DropMeta } from '../../../lib/api';

interface ReceiveModalProps {
  pendingFile: DropMeta;
  downloading: boolean;
  onClose: () => void;
  onDownload: () => void;
}

function formatCountdown(ms: number): string {
  if (ms <= 0) return 'Expires in under a minute';
  const totalMin = Math.floor(ms / 60000);
  if (totalMin < 60) {
    if (totalMin <= 1) return 'Expires in under a minute';
    return `Expires in ${totalMin}m`;
  }
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return `Expires in ${h}h ${m}m`;
}

export function ReceiveModal({ pendingFile, downloading, onClose, onDownload }: ReceiveModalProps) {
  const [countdown, setCountdown] = useState<string>(() =>
    pendingFile.expiresAt ? formatCountdown(pendingFile.expiresAt - Date.now()) : ''
  );

  useEffect(() => {
    if (!pendingFile.expiresAt) return;
    const update = () => setCountdown(formatCountdown(pendingFile.expiresAt! - Date.now()));
    update();
    const id = setInterval(update, 30000);
    return () => clearInterval(id);
  }, [pendingFile.expiresAt]);

  return (
    <Dialog isOpen={true} onOpenChange={(open) => { if (!open) onClose(); }} width={420} purpose="info" padding={6} style={{ border: 'none', outline: 'none', borderRadius: 20, boxShadow: '0 16px 48px rgba(20,20,20,0.16)' }}>
      <div style={{ position: 'relative', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12, textAlign: 'center', background: '#FFFFFF', border: 'none', outline: 'none', borderRadius: 20, padding: 28 }}>
        <button type="button" aria-label="Close" onClick={onClose} disabled={downloading} style={{ position: 'absolute', top: 12, right: 12, background: 'transparent', border: 'none', cursor: 'pointer', color: '#6F6F6F', padding: 4, borderRadius: 6 }}>
          <CloseIcon />
        </button>
        <div style={{ width: 48, height: 48, borderRadius: 24, background: 'rgba(224,62,0,0.10)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <FileIcon />
        </div>
        <Text as="h2" style={{ fontSize: 17, fontWeight: 600, margin: 0, wordBreak: 'break-word' }}>{pendingFile.name}</Text>
        <Text as="p" style={{ fontSize: 13, color: '#6F6F6F', margin: 0 }}>
          {formatSize(pendingFile.size)}{pendingFile.type ? ` · ${pendingFile.type}` : ''}
        </Text>
        {pendingFile.expiresAt ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, color: '#6F6F6F' }}>
            <ClockIcon />
            <span>{countdown}</span>
          </div>
        ) : (
          <Text as="p" style={{ fontSize: 13, color: '#6F6F6F', margin: 0 }}>This file deletes itself 24 hours after it was sent.</Text>
        )}
        <Button
          label="Download"
          variant="primary"
          width="100%"
          style={downloading ? { width: '100%', height: 48, borderRadius: 12, background: '#E5E5E5', color: '#9A9A9A', border: 'none' } : { width: '100%', height: 48, borderRadius: 12, background: '#E03E00', color: '#FFFFFF', border: 'none' }}
          onClick={onDownload}
          isDisabled={downloading}
        >
          {downloading ? 'Downloading…' : 'Download'}
        </Button>
      </div>
    </Dialog>
  );
}