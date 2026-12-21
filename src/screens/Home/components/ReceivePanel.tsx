import { Text } from '@astryxdesign/core/Text';
import { Button } from '@astryxdesign/core/Button';
import { ReceiveModal } from './ReceiveModal';
import { openAdLink } from '../../../lib/ads';
import type { useReceive } from '../../../hooks/useReceive';
import type { useDirectReceive } from '../../../hooks/useDirectReceive';
import { DirectReceivePanel } from './DirectReceivePanel';

type ReceiveHook = ReturnType<typeof useReceive>;

interface ReceivePanelProps {
  receive: ReceiveHook;
  direct: ReturnType<typeof useDirectReceive>;
}

export function ReceivePanel({ receive, direct }: ReceivePanelProps) {
  const directState = direct.directReceiveState;
  const primaryStyle: React.CSSProperties = { width: '100%', height: 48, borderRadius: 12, background: 'var(--drop-accent)', color: 'var(--drop-on-accent)', border: 'none' };
  const disabledPrimaryStyle: React.CSSProperties = { width: '100%', height: 48, borderRadius: 12, background: 'var(--drop-disabled-bg)', color: 'var(--drop-faint)', border: 'none' };

  return (
    <section className="drop-panel drop-panel--receive anim-in anim-delay-2" style={{ background: 'var(--drop-card)', border: '1px solid var(--drop-line)', borderRadius: 20, padding: 28, display: 'flex', flexDirection: 'column', gap: 16, boxShadow: '0 8px 32px var(--drop-shadow-08)', minHeight: 0 }}>
      {directState.kind !== 'none' ? (
        <DirectReceivePanel
          state={directState}
          onStart={() => void direct.startDirectReceive()}
          onAccept={direct.acceptDirectReceive}
          onCancel={direct.cancelDirectReceive}
          onDismiss={direct.dismissDirectReceive}
        />
      ) : (
        <>
      <input className="receive-single-input" value={receive.receiveInput} onChange={(e)=>receive.setReceiveInput(e.target.value)} onKeyDown={(e)=>{if(e.key==='Enter') receive.handleReceive();}} placeholder="Code or link" autoComplete="off" autoCapitalize="characters" spellCheck={false} aria-label="Code or link" />
      {receive.receiveError && (
        <Text as="p" role="alert" style={{ color: 'var(--drop-danger)', background: 'var(--drop-danger-wash)', border: '1px solid var(--drop-danger-line)', borderRadius: 10, padding: '10px 12px', fontSize: 13, margin: 0, lineHeight: 1.5 }}>
          {receive.receiveError}
        </Text>
      )}
      <div style={{ marginTop: 'auto', width: '100%', display: 'block' }}>
        <Button
          label="Get my file"
          variant="primary"
          width="100%"
          style={receive.detected && receive.detected.kind !== 'invalid' && !receive.receiving ? primaryStyle : disabledPrimaryStyle}
          onClick={() => { openAdLink('receive'); receive.handleReceive(); }}
          isDisabled={receive.receiving}
        >
          {receive.receiving ? 'Loading…' : 'Get my file'}
        </Button>
      </div>
      {receive.pendingFile && (
        <ReceiveModal
          pendingFile={receive.pendingFile}
          downloading={receive.downloading}
          downloadState={receive.downloadState}
          downloadProgress={receive.downloadProgress}
          onClose={receive.closePending}
          onDownload={receive.handleDownload}
        />
      )}
        </>
      )}
    </section>
  );
}