import { Dialog } from '@astryxdesign/core/Dialog';
import { Text } from '@astryxdesign/core/Text';
import { Button } from '@astryxdesign/core/Button';
import { FileIcon, CheckIcon, CloseIcon } from './BrandMark';
import { formatSize } from '../../../lib/format';
import { TabLockChip } from './TabLockChip';
import type { SendState } from '../../../hooks/useSend';

interface UploadModalProps {
  file: File;
  progress: number;
  sendState: SendState;
  onCancel: () => void;
  onTryAgain: () => void;
  onDone: () => void;
  onCopy: (code: string) => void;
  onShare: (code: string, filename: string) => void;
  onCopyLink: (code: string) => void;
  linkCopied: boolean;
}

export function UploadModal({ file, progress, sendState, onCancel, onTryAgain, onDone, onCopy, onShare, onCopyLink, linkCopied }: UploadModalProps) {
  const isError = sendState.kind === 'error';
  const isDone = sendState.kind === 'done';
  const code = isDone ? (sendState as { kind: 'done'; code: string }).code : '';

  return (
    <Dialog isOpen={true} onOpenChange={(open) => { if (!open) onCancel(); }} width={420} maxHeight="calc(100dvh - 32px)" purpose="info" padding={0} style={{ border: 'none', outline: 'none', borderRadius: 20, boxShadow: '0 16px 48px var(--drop-shadow-16)' }}>
      <div className="dialog-scroll" style={{ position: 'relative', background: 'var(--drop-card)', border: 'none', outline: 'none', borderRadius: 20, padding: 24, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12, textAlign: 'center' }}>
        {!isDone && (
          <button type="button" aria-label="Close" onClick={onCancel} className="modal-close" style={{ position: 'absolute', top: 8, right: 8, background: 'var(--drop-surface-2)', border: 'none', cursor: 'pointer', color: 'var(--drop-ink)', padding: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <CloseIcon />
          </button>
        )}
        {isDone ? (
          <>
            <div style={{ width: 56, height: 56, borderRadius: 28, background: 'color-mix(in srgb, var(--drop-accent) 10%, transparent)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <CheckIcon />
            </div>
            <Text as="p" style={{ fontSize: 15, fontWeight: 600, margin: 0 }}>Share the code or link.</Text>
            <div className="direct-code" style={{ fontSize: 56, fontWeight: 700, letterSpacing: '0.12em', lineHeight: 1, paddingLeft: '0.12em' }}>{code}</div>
            <div style={{ display: 'flex', gap: 8, width: '100%', flexWrap: 'wrap', justifyContent: 'center' }}>
              <Button label="Copy code" variant="secondary" style={{ height: 48, borderRadius: 10, background: 'var(--drop-card)', color: 'var(--drop-ink)', border: '1px solid var(--drop-line)', flex: '1 1 100px' }} onClick={() => onCopy(code)}>
                Copy code
              </Button>
              <Button label="Share" variant="secondary" style={{ height: 48, borderRadius: 10, background: 'var(--drop-card)', color: 'var(--drop-ink)', border: '1px solid var(--drop-line)', flex: 1 }} onClick={() => onShare(code, file.name)}>
                Share
              </Button>
              <Button label="Copy link" variant="secondary" style={{ height: 48, borderRadius: 10, background: 'var(--drop-card)', color: 'var(--drop-ink)', border: '1px solid var(--drop-line)', flex: 1 }} onClick={() => onCopyLink(code)}>
                {linkCopied ? 'Link copied' : 'Copy link'}
              </Button>
            </div>
            <Button label="Done" variant="primary" width="100%" style={{ width: '100%', height: 48, borderRadius: 12, background: 'var(--drop-accent)', color: 'var(--drop-on-accent)', border: 'none' }} onClick={onDone}>
              Done
            </Button>
          </>
        ) : isError ? (
          <>
            <Text as="p" style={{ color: 'var(--drop-danger)', fontSize: 14, margin: 0 }}>{(sendState as { kind: 'error'; message: string }).message}</Text>
            <div style={{ display: 'flex', gap: 12, width: '100%' }}>
              <Button label="Close" variant="secondary" style={{ height: 48, borderRadius: 10, background: 'var(--drop-card)', color: 'var(--drop-ink)', border: '1px solid var(--drop-line)', flex: 1 }} onClick={onCancel}>
                Close
              </Button>
              <Button label="Try again" variant="primary" width="100%" style={{ height: 48, borderRadius: 12, background: 'var(--drop-accent)', color: 'var(--drop-on-accent)', border: 'none', flex: 1 }} onClick={onTryAgain}>
                Try again
              </Button>
            </div>
          </>
        ) : (
          <>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, width: '100%' }}>
              <FileIcon />
              <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0, flex: 1, textAlign: 'left' }}>
                <Text as="span" style={{ fontSize: 15, fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{file.name}</Text>
                <Text as="span" style={{ fontSize: 13, color: 'var(--drop-muted)' }}>{formatSize(file.size)}</Text>
              </div>
            </div>
            <div style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 12 }}>
              <div style={{ flex: 1, height: 6, borderRadius: 3, background: 'var(--drop-line-soft)', overflow: 'hidden' }}>
                <div className="progress-fill" style={{ height: '100%', background: 'var(--drop-accent)', borderRadius: 3, width: `${progress}%` }} />
              </div>
              <Text as="span" style={{ fontSize: 13, color: 'var(--drop-muted)', minWidth: 36, textAlign: 'right' }}>{progress}%</Text>
            </div>
            <TabLockChip state={{ mode: 'transfer', percent: progress }} />
            <Button label="Cancel upload" variant="secondary" style={{ height: 48, borderRadius: 10, background: 'var(--drop-card)', color: 'var(--drop-ink)', border: '1px solid var(--drop-line)', width: '100%' }} onClick={onCancel}>
              Cancel upload
            </Button>
          </>
        )}
      </div>
    </Dialog>
  );
}