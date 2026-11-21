// Configuration point: drop the ad network script/tag here once an account exists.
const AD_NETWORK_TAG: string | null = null;

export function AdSlot() {
  if (AD_NETWORK_TAG) {
    return <div style={{ width: 300, height: 250 }} dangerouslySetInnerHTML={{ __html: AD_NETWORK_TAG }} />;
  }
  return (
    <div style={{ width: 300, height: 250, border: '1px solid #E6E4DF', borderRadius: 12, background: '#FAFAF8', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 8, position: 'relative' }}>
      <span style={{ position: 'absolute', top: 6, right: 8, fontSize: 10, color: '#BFBFBF', textTransform: 'uppercase', letterSpacing: '0.08em' }}>Ad</span>
      <span style={{ fontSize: 22, fontWeight: 700, color: '#E03E00', letterSpacing: '-0.02em' }}>drop</span>
      <span style={{ fontSize: 12, color: '#6F6F6F', textAlign: 'center', padding: '0 16px' }}>Your file deletes itself in 24 hours.</span>
    </div>
  );
}