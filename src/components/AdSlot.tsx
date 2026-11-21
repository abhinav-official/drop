import { useEffect } from 'react';

// Configuration point: publisher ID and slot ID for Google AdSense.
const ADSENSE_CLIENT = 'ca-pub-8348401937560280';
const ADSENSE_SLOT = '';

// Monetag In-Page Push configuration.
const MONETAG_ZONE_ID = '12316586';
const MONETAG_SRC = 'https://nap5k.com/tag.min.js';

// Module-level guard so the Monetag script is injected only once per page session.
let monetagInjected = false;
let monetagCount = 0;
let monetagScript: HTMLScriptElement | null = null;

export function AdSlot() {
  const clientConfigured = Boolean(ADSENSE_CLIENT);
  const fullyConfigured = Boolean(ADSENSE_CLIENT && ADSENSE_SLOT);

  useEffect(() => {
    if (!clientConfigured || typeof document === 'undefined') return;
    if (!document.querySelector('meta[name="google-adsense-account"]')) {
      const meta = document.createElement('meta');
      meta.name = 'google-adsense-account';
      meta.content = ADSENSE_CLIENT;
      document.head.appendChild(meta);
    }
    if (!document.querySelector('script[data-adsense]')) {
      const s = document.createElement('script');
      s.async = true;
      s.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${ADSENSE_CLIENT}`;
      s.crossOrigin = 'anonymous';
      s.setAttribute('data-adsense', 'true');
      document.head.appendChild(s);
    }
  }, [clientConfigured]);

  useEffect(() => {
    if (!fullyConfigured || typeof window === 'undefined') return;
    try {
      const w = window as unknown as { adsbygoogle?: unknown[] };
      (w.adsbygoogle = w.adsbygoogle || []).push({});
    } catch {
      // ignore
    }
  }, [fullyConfigured]);

  // Monetag injection: only when AdSense slot is not configured.
  useEffect(() => {
    if (fullyConfigured || typeof document === 'undefined') return;
    monetagCount += 1;
    if (!monetagInjected) {
      const s = document.createElement('script');
      s.dataset.zone = MONETAG_ZONE_ID;
      s.src = MONETAG_SRC;
      s.async = true;
      document.body.appendChild(s);
      monetagScript = s;
      monetagInjected = true;
    }
    return () => {
      monetagCount -= 1;
      if (monetagCount <= 0 && monetagScript) {
        monetagScript.remove();
        monetagScript = null;
        monetagInjected = false;
      }
    };
  }, [fullyConfigured]);

  if (!fullyConfigured) {
    return (
      <div style={{ width: 300, height: 250, border: '1px solid #E6E4DF', borderRadius: 12, background: '#FAFAF8', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 8, position: 'relative' }}>
        <span style={{ position: 'absolute', top: 6, right: 8, fontSize: 10, color: '#BFBFBF', textTransform: 'uppercase', letterSpacing: '0.08em' }}>Ad</span>
        <span style={{ fontSize: 22, fontWeight: 700, color: '#E03E00', letterSpacing: '-0.02em' }}>drop</span>
        <span style={{ fontSize: 12, color: '#6F6F6F', textAlign: 'center', padding: '0 16px' }}>Your file deletes itself in 24 hours.</span>
      </div>
    );
  }

  return (
    <div style={{ width: 300, height: 250, position: 'relative' }}>
      <span style={{ position: 'absolute', top: 6, right: 8, fontSize: 10, color: '#BFBFBF', textTransform: 'uppercase', letterSpacing: '0.08em', zIndex: 1 }}>Ad</span>
      <ins
        className="adsbygoogle"
        style={{ display: 'inline-block', width: 300, height: 250 }}
        data-ad-client={ADSENSE_CLIENT}
        data-ad-slot={ADSENSE_SLOT}
      />
    </div>
  );
}