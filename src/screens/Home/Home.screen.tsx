import { useLayoutEffect, useRef } from 'react';
import { Text } from '@astryxdesign/core/Text';
import { BrandMark } from './components/BrandMark';
import { SendPanel } from './components/SendPanel';
import { ReceivePanel } from './components/ReceivePanel';
import { PanelSwitch } from './components/PanelSwitch';
import './Home.css';

import type { useHome } from './useHome';

type HomeScreenProps = ReturnType<typeof useHome>;

export function HomeScreen({ send, receive, directSend, directReceive, panel, setPanel }: HomeScreenProps) {
  const panelsRef = useRef<HTMLDivElement>(null);
  const prevHeight = useRef<number | null>(null);
  const switchPanel = (next: typeof panel) => {
    if (next === panel) return;
    prevHeight.current = panelsRef.current?.getBoundingClientRect().height ?? null;
    setPanel(next);
  };
  useLayoutEffect(() => {
    const el = panelsRef.current;
    const from = prevHeight.current;
    prevHeight.current = null;
    if (!el || from == null || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const to = el.getBoundingClientRect().height;
    if (Math.abs(to - from) < 1) return;
    el.style.height = `${from}px`;
    el.style.overflow = 'hidden';
    const anim = el.animate([{ height: `${from}px` }, { height: `${to}px` }], { duration: 280, easing: 'cubic-bezier(.22,1,.36,1)' });
    anim.onfinish = anim.oncancel = () => { el.style.height = ''; el.style.overflow = ''; };
  }, [panel]);
  return (
    <div className="drop-shell" style={{ minHeight: '100dvh', display: 'flex', alignItems: 'flex-start', justifyContent: 'center', background: 'var(--drop-canvas)', color: 'var(--drop-ink)', padding: 'clamp(28px, 7vh, 72px) 24px 24px', boxSizing: 'border-box', fontFamily: 'system-ui, -apple-system, sans-serif', position: 'relative', overflow: 'hidden', backgroundImage: 'var(--drop-hero-bg)' }}>
      <div className="drop-layout" style={{ width: '100%', maxWidth: 1180, position: 'relative', zIndex: 1, display: 'grid', gridTemplateColumns: 'minmax(340px, 420px) 1fr', gap: 'clamp(36px, 6vw, 88px)', alignItems: 'start' }}>
        <main className="drop-box anim-in" data-active-panel={panel} aria-label="Send or receive files">
          <PanelSwitch active={panel} onChange={switchPanel} />
          <div className="drop-box-panels" ref={panelsRef}>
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
          </div>
        </main>
        <section className="drop-brand anim-in anim-delay-1">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 18 }}>
            <BrandMark size={30} />
            <Text as="span" style={{ fontSize: 30, fontWeight: 700, display: 'block', lineHeight: 1, letterSpacing: '-0.01em' }}>drop</Text>
          </div>
          <Text as="h1" className="drop-title" style={{ fontWeight: 650, letterSpacing: '-0.03em', lineHeight: 1.04, margin: 0, color: 'var(--drop-ink)' }}>Transfer any files.</Text>
          <Text as="p" className="drop-subtitle" style={{ color: 'var(--drop-muted)', margin: '16px 0 0', lineHeight: 1.5, maxWidth: 560 }}>
            No account needed.
          </Text>
          <div className="canvas-art" data-direction={panel} aria-hidden="true">
            <span className="canvas-orbit canvas-orbit--one" />
            <span className="canvas-orbit canvas-orbit--two" />
            <span className="canvas-line" />
            <span className="canvas-node canvas-node--one" />
            <span className="canvas-node canvas-node--two" />
          </div>
          <footer style={{ marginTop: 22, color: 'var(--drop-muted)', fontSize: 12, lineHeight: 1.6 }}>
            <p style={{ margin: 0 }}>
              <a href="/how-it-works" style={{ color: 'var(--drop-muted)', textDecoration: 'none' }}>About</a>
              <span style={{ margin: '0 8px', color: 'var(--drop-dot-off)' }}>·</span>
              <a href="/privacy" style={{ color: 'var(--drop-muted)', textDecoration: 'none' }}>Privacy</a>
              <span style={{ margin: '0 8px', color: 'var(--drop-dot-off)' }}>·</span>
              <a href="https://github.com/abhinav-official/drop" style={{ color: 'var(--drop-muted)', textDecoration: 'none' }}>GitHub</a>
            </p>
          </footer>
        </section>
      </div>
      <div aria-hidden="true" className="watermark" style={{ position: 'absolute', right: -60, bottom: -60, opacity: 0.04, pointerEvents: 'none', zIndex: 0 }}>
        <BrandMark size={300} />
      </div>
    </div>
  );
}
