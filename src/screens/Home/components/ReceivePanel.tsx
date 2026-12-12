import { Heading } from '@astryxdesign/core/Heading';
import { Text } from '@astryxdesign/core/Text';
import { Button } from '@astryxdesign/core/Button';
import { CodeInput } from './CodeInput';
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
  const primaryStyle: React.CSSProperties = { width: '100%', height: 48, borderRadius: 12, background: '#E03E00', color: '#FFFFFF', border: 'none' };
  const disabledPrimaryStyle: React.CSSProperties = { width: '100%', height: 48, borderRadius: 12, background: '#E5E5E5', color: '#9A9A9A', border: 'none' };

  return (
    <section className="drop-panel drop-panel--receive" style={{ background: '#FFFFFF', border: '1px solid #E6E4DF', borderRadius: 20, padding: 28, display: 'flex', flexDirection: 'column', gap: 16, boxShadow: '0 8px 32px rgba(20,20,20,0.08)', minHeight: 0 }}>
      <Heading level={2} style={{ fontSize: 15, fontWeight: 600, margin: 0 }}>Receive files</Heading>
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
      <CodeInput
        codeBoxes={receive.codeBoxes}
        boxRefs={receive.boxRefs}
        updateBox={receive.updateBox}
        handleBoxKeyDown={receive.handleBoxKeyDown}
        handleBoxPaste={receive.handleBoxPaste}
      />
      <Text as="p" style={{ color: '#6F6F6F', fontSize: 13, margin: 0, textAlign: 'center' }}>Codes work for 24 hours from when the file was sent.</Text>
      {receive.receiveError && (
        <Text as="p" role="alert" style={{ color: '#B3261E', background: '#FFF7F7', border: '1px solid #F0C9C9', borderRadius: 10, padding: '10px 12px', fontSize: 13, margin: 0, lineHeight: 1.5 }}>
          {receive.receiveError}
        </Text>
      )}
      <div style={{ marginTop: 'auto', width: '100%', display: 'block' }}>
        <Button
          label="Get my file"
          variant="primary"
          width="100%"
          style={receive.fullCode.trim().length === 6 && !receive.receiving ? primaryStyle : disabledPrimaryStyle}
          onClick={() => { openAdLink('receive'); receive.handleReceive(); }}
          isDisabled={receive.receiving}
        >
          {receive.receiving ? 'Loading…' : 'Get my file'}
        </Button>
        <Text as="p" style={{ fontSize: 12, color: '#555555', margin: '8px 0 0', textAlign: 'center', lineHeight: 1.5 }}>
          Free with ads. This button may open one ad tab, once per visit. Your file stays on this tab.
        </Text>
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