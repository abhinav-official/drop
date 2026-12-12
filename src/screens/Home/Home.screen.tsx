import { Text } from '@astryxdesign/core/Text';
import { BrandMark } from './components/BrandMark';
import { SendPanel } from './components/SendPanel';
import { ReceivePanel } from './components/ReceivePanel';
import { TransfersCounter } from './components/TransfersCounter';
import './Home.css';

import type { useHome } from './useHome';

type HomeScreenProps = ReturnType<typeof useHome>;

export function HomeScreen({ send, receive, counter, directSend, directReceive }: HomeScreenProps) {
  return (
    <div className="drop-shell" style={{ minHeight: '100dvh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#FAFAF8', color: '#141414', padding: 24, boxSizing: 'border-box', fontFamily: 'system-ui, -apple-system, sans-serif', position: 'relative', overflow: 'hidden', backgroundImage: 'radial-gradient(ellipse at 30% 20%, rgba(224,62,0,0.08) 0%, transparent 55%), radial-gradient(ellipse at 70% 80%, rgba(255,180,80,0.10) 0%, transparent 60%), radial-gradient(ellipse at center, #FAFAF8 0%, #F2F1ED 100%)' }}>
      <div aria-hidden="true" className="tiles" style={{ position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 0 }}>
        <span style={{ position: 'absolute', background: '#FFFFFF', border: '1px solid #E6E4DF', borderRadius: 8, padding: '6px 12px', fontSize: 12, color: '#6F6F6F', opacity: 0.5, boxShadow: '0 2px 8px rgba(20,20,20,0.04)', top: '12%', left: '6%', transform: 'rotate(-8deg)' }}>.pdf</span>
        <span style={{ position: 'absolute', background: '#FFFFFF', border: '1px solid #E6E4DF', borderRadius: 8, padding: '6px 12px', fontSize: 12, color: '#6F6F6F', opacity: 0.5, boxShadow: '0 2px 8px rgba(20,20,20,0.04)', top: '22%', right: '8%', transform: 'rotate(6deg)' }}>.jpg</span>
        <span style={{ position: 'absolute', background: '#FFFFFF', border: '1px solid #E6E4DF', borderRadius: 8, padding: '6px 12px', fontSize: 12, color: '#6F6F6F', opacity: 0.5, boxShadow: '0 2px 8px rgba(20,20,20,0.04)', bottom: '18%', left: '10%', transform: 'rotate(4deg)' }}>.zip</span>
        <span style={{ position: 'absolute', background: '#FFFFFF', border: '1px solid #E6E4DF', borderRadius: 8, padding: '6px 12px', fontSize: 12, color: '#6F6F6F', opacity: 0.5, boxShadow: '0 2px 8px rgba(20,20,20,0.04)', bottom: '12%', right: '6%', transform: 'rotate(-5deg)' }}>.mp4</span>
      </div>
      <div style={{ width: '100%', maxWidth: 980, position: 'relative', zIndex: 1 }}>
        <header style={{ marginBottom: 24 }} className="anim-in drop-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
            <BrandMark size={28} />
            <Text as="span" style={{ fontSize: 28, fontWeight: 700, display: 'block', lineHeight: 1, letterSpacing: '-0.01em' }}>drop</Text>
          </div>
          <Text as="h1" className="drop-title" style={{ fontSize: 40, fontWeight: 600, letterSpacing: '-0.02em', lineHeight: 1.1, margin: '8px 0 0', color: '#141414' }}>Send files, any size. No account.</Text>
          <Text as="p" className="drop-subtitle" style={{ fontSize: 17, color: '#6F6F6F', margin: '10px 0 0', lineHeight: 1.4 }}>One file up to 100 MB by 6-letter code. Or many files direct, peer to peer, browser to browser, with no size limit and nothing stored.</Text>
        </header>
        <main className={directReceive.directReceiveState.kind !== 'none' ? 'drop-main drop-main--receive-first' : 'drop-main'} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 20, alignItems: 'stretch' }}>
          <SendPanel
            file={send.file}
            files={send.files}
            setFiles={send.setFiles}
            sendState={send.sendState}
            progress={send.progress}
            onFiles={send.onFiles}
            onRemoveFile={send.removeFile}
            onSend={send.handleSend}
            onCancelUpload={send.cancelUpload}
            onReset={send.reset}
            direct={directSend}
          />
          <ReceivePanel receive={receive} direct={directReceive} />
        </main>
        <TransfersCounter displayCount={counter.displayCount} statsVisible={counter.statsVisible} pulse={counter.pulse} />
        <div style={{ marginTop: 24, textAlign: 'center', color: '#555555', fontSize: 13 }} className="anim-in anim-delay-3">
          Free. No account. Code up to 100 MB, deletes in 24 hours. Direct any size, stores nothing.
        </div>
        <footer style={{ marginTop: 16, textAlign: 'center', color: '#6F6F6F', fontSize: 12, lineHeight: 1.6 }}>
          <p style={{ margin: 0 }}>
            <a href="/how-it-works" style={{ color: '#6F6F6F', textDecoration: 'none' }}>How it works</a>
            <span style={{ margin: '0 8px', color: '#BFBFBF' }}>·</span>
            <a href="/wetransfer-alternative" style={{ color: '#6F6F6F', textDecoration: 'none' }}>WeTransfer alternative</a>
            <span style={{ margin: '0 8px', color: '#BFBFBF' }}>·</span>
            <a href="/privacy" style={{ color: '#6F6F6F', textDecoration: 'none' }}>Privacy</a>
            <span style={{ margin: '0 8px', color: '#BFBFBF' }}>·</span>
            <a href="https://github.com/abhinav-official/drop" style={{ color: '#6F6F6F', textDecoration: 'none' }}>Open source (MIT) on GitHub</a>
          </p>
        </footer>
      </div>
      <div aria-hidden="true" className="watermark" style={{ position: 'absolute', right: -40, bottom: -40, opacity: 0.04, pointerEvents: 'none', zIndex: 0 }}>
        <BrandMark size={220} />
      </div>
    </div>
  );
}