import { Dialog } from '@astryxdesign/core/Dialog';
import { Text } from '@astryxdesign/core/Text';
import { Button } from '@astryxdesign/core/Button';
import { AdSlot } from '../../../components/AdSlot';
import { FileIcon, CheckIcon, CloseIcon } from './BrandMark';
import { formatSize } from '../../../lib/format';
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
    <Dialog isOpen={true} onOpenChange={(open) => { if (!open) onCancel(); }} width={420} purpose="info" padding={6} style={{ border: 'none', outline: 'none', borderRadius: 20, boxShadow: '0 16px 48px rgba(20,20,20,0.16)' }}>
      <div style={{ position: 'relative', background: '#FFFFFF', border: 'none', outline: 'none', borderRadius: 20, padding: 24, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12, textAlign: 'center' }}>
        {!isDone && (
          <button type="button" aria-label="Close" onClick={onCancel} style={{ position: 'absolute', top: 12, right: 12, background: 'transparent', border: 'none', cursor: 'pointer', color: '#6F6F6F', padding: 4, borderRadius: 6 }}>
            <CloseIcon />
          </button>
        )}
        {isDone ? (
          <>
            <div style={{ width: 56, height: 56, borderRadius: 28, background: 'rgba(224,62,0,0.10)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <CheckIcon />
            </div>
            <div style={{ fontSize: 56, fontWeight: 700, letterSpacing: '0.12em', lineHeight: 1 }}>{code}</div>
            <div style={{ display: 'flex', gap: 8, width: '100%', flexWrap: 'wrap', justifyContent: 'center' }}>
              <Button label="Copy code" variant="secondary" style={{ height: 40, borderRadius: 8, background: '#FFFFFF', color: '#141414', border: '1px solid #E6E4DF', flex: 1 }} onClick={() => onCopy(code)}>
                Copy code
              </Button>
              <Button label="Share" variant="secondary" style={{ height: 40, borderRadius: 8, background: '#FFFFFF', color: '#141414', border: '1px solid #E6E4DF', flex: 1 }} onClick={() => onShare(code, file.name)}>
                Share
              </Button>
              <Button label="Copy link" variant="secondary" style={{ height: 40, borderRadius: 8, background: '#FFFFFF', color: '#141414', border: '1px solid #E6E4DF', flex: 1 }} onClick={() => onCopyLink(code)}>
                {linkCopied ? 'Link copied' : 'Copy link'}
              </Button>
            </div>
            <AdSlot />
            <Button label="Done" variant="primary" width="100%" style={{ width: '100%', height: 48, borderRadius: 12, background: '#E03E00', color: '#FFFFFF', border: 'none' }} onClick={onDone}>
              Done
            </Button>
          </>
        ) : isError ? (
          <>
            <Text as="p" style={{ color: '#D32F2F', fontSize: 14, margin: 0 }}>{(sendState as { kind: 'error'; message: string }).message}</Text>
            <AdSlot />
            <div style={{ display: 'flex', gap: 12, width: '100%' }}>
              <Button label="Close" variant="secondary" style={{ height: 40, borderRadius: 8, background: '#FFFFFF', color: '#141414', border: '1px solid #E6E4DF', flex: 1 }} onClick={onCancel}>
                Close
              </Button>
              <Button label="Try again" variant="primary" width="100%" style={{ height: 48, borderRadius: 12, background: '#E03E00', color: '#FFFFFF', border: 'none', flex: 1 }} onClick={onTryAgain}>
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
                <Text as="span" style={{ fontSize: 13, color: '#6F6F6F' }}>{formatSize(file.size)}</Text>
              </div>
            </div>
            <div style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 12 }}>
              <div style={{ flex: 1, height: 6, borderRadius: 3, background: '#F0F0F0', overflow: 'hidden' }}>
                <div style={{ height: '100%', background: '#E03E00', borderRadius: 3, transition: 'width 0.15s', width: `${progress}%` }} />
              </div>
              <Text as="span" style={{ fontSize: 13, color: '#6F6F6F', minWidth: 36, textAlign: 'right' }}>{progress}%</Text>
            </div>
            <AdSlot />
            <Button label="Cancel upload" variant="secondary" style={{ height: 40, borderRadius: 8, background: '#FFFFFF', color: '#141414', border: '1px solid #E6E4DF', width: '100%' }} onClick={onCancel}>
              Cancel upload
            </Button>
          </>
        )}
      </div>
    </Dialog>
  );
}