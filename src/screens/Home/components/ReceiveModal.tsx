import { useState, useEffect } from 'react';
import { Dialog } from '@astryxdesign/core/Dialog';
import { Text } from '@astryxdesign/core/Text';
import { Button } from '@astryxdesign/core/Button';
import { FileIcon, CloseIcon, ClockIcon, CheckIcon } from './BrandMark';
import { formatSize } from '../../../lib/format';
import { TabLockChip } from './TabLockChip';
import type { DropMeta } from '../../../lib/api';

interface ReceiveModalProps {
  pendingFile: DropMeta;
  downloading: boolean;
  downloadState: 'idle' | 'downloading' | 'done';
  downloadProgress: number;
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

export function ReceiveModal({ pendingFile, downloading, downloadState, downloadProgress, onClose, onDownload }: ReceiveModalProps) {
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

  const isDownloading = downloadState === 'downloading';
  const isDone = downloadState === 'done';

  return (
    <Dialog isOpen={true} onOpenChange={(open) => { if (!open && !downloading) onClose(); }} width={420} maxHeight="calc(100dvh - 32px)" purpose="info" padding={0} style={{ border: 'none', outline: 'none', borderRadius: 20, boxShadow: '0 16px 48px var(--drop-shadow-16)' }}>
      <div className="dialog-scroll" style={{ position: 'relative', background: 'var(--drop-card)', border: 'none', outline: 'none', borderRadius: 20, padding: 24, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12, textAlign: 'center' }}>
        <button type="button" aria-label="Close" onClick={onClose} disabled={downloading} className="modal-close" style={{ position: 'absolute', top: 8, right: 8, background: 'var(--drop-surface-2)', border: 'none', cursor: 'pointer', color: 'var(--drop-ink)', padding: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <CloseIcon />
        </button>
        {isDone ? (
          <>
            <div style={{ width: 56, height: 56, borderRadius: 28, background: 'color-mix(in srgb, var(--drop-accent) 10%, transparent)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <CheckIcon />
            </div>
            <Text as="p" style={{ fontSize: 15, fontWeight: 600, margin: 0 }}>Downloaded</Text>
          </>
        ) : isDownloading ? (
          <>
            <Text as="p" style={{ fontSize: 15, fontWeight: 600, margin: 0 }}>Downloading…</Text>
            <div style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 12 }}>
              <div style={{ flex: 1, height: 6, borderRadius: 3, background: 'var(--drop-line-soft)', overflow: 'hidden' }}>
                <div className="progress-fill" style={{ height: '100%', background: 'var(--drop-accent)', borderRadius: 3, width: `${downloadProgress}%` }} />
              </div>
              <Text as="span" style={{ fontSize: 13, color: 'var(--drop-muted)', minWidth: 36, textAlign: 'right' }}>{downloadProgress}%</Text>
            </div>
            <TabLockChip state={{ mode: 'transfer', percent: downloadProgress }} />
          </>
        ) : (
          <>
            <div style={{ width: 48, height: 48, borderRadius: 24, background: 'color-mix(in srgb, var(--drop-accent) 10%, transparent)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <FileIcon />
            </div>
            <Text as="h2" style={{ fontSize: 17, fontWeight: 600, margin: 0, wordBreak: 'break-word' }}>{pendingFile.name}</Text>
            <Text as="p" style={{ fontSize: 13, color: 'var(--drop-muted)', margin: 0 }}>
              {formatSize(pendingFile.size)}{pendingFile.type ? ` · ${pendingFile.type}` : ''}
            </Text>
            {pendingFile.expiresAt ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, color: 'var(--drop-muted)' }}>
                <ClockIcon />
                <span>{countdown}</span>
              </div>
            ) : (
              <Text as="p" style={{ fontSize: 13, color: 'var(--drop-muted)', margin: 0 }}>This file deletes itself 24 hours after it was sent.</Text>
            )}
            <Button
              label="Download"
              variant="primary"
              width="100%"
              style={{ width: '100%', height: 48, borderRadius: 12, background: 'var(--drop-accent)', color: 'var(--drop-on-accent)', border: 'none' }}
              onClick={onDownload}
              isDisabled={downloading}
            >
              Download
            </Button>
          </>
        )}
      </div>
    </Dialog>
  );
}