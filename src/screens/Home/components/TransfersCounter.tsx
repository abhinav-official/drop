import { Text } from '@astryxdesign/core/Text';

interface TransfersCounterProps {
  displayCount: number | null;
  statsVisible: boolean;
  pulse: boolean;
}

export function TransfersCounter({ displayCount, statsVisible, pulse }: TransfersCounterProps) {
  if (!statsVisible || displayCount === null) return null;
  return (
    <div style={{ marginTop: 28, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
      <div className={pulse ? 'pulse' : ''} style={{ fontSize: 52, fontWeight: 700, lineHeight: 1, color: '#141414', fontVariantNumeric: 'tabular-nums' }}>
        {displayCount.toLocaleString('en-US')}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <span className="live-dot" style={{ width: 8, height: 8, borderRadius: 4, background: '#2E9E5B', display: 'inline-block' }} />
        <Text as="span" style={{ fontSize: 13, color: '#6F6F6F' }}>files transferred</Text>
      </div>
    </div>
  );
}