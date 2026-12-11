import { Text } from '@astryxdesign/core/Text';
import type { ModeDecision, SendMode } from '../../../lib/mode';

interface ModeSwitchProps {
  decision: ModeDecision;
  onPick: (mode: SendMode) => void;
}

const OPTIONS: Array<{
  mode: SendMode;
  title: string;
  line: string;
}> = [
  {
    mode: 'code',
    title: 'Code',
    line: 'Uploads once. Receiver uses a 6-letter code within 24 hours. Up to 100 MB.',
  },
  {
    mode: 'direct',
    title: 'Direct',
    line: 'Browser to browser, nothing stored, no size cap. Both of you online, full link.',
  },
];

export function ModeSwitch({ decision, onPick }: ModeSwitchProps) {
  return (
    <div
      role="radiogroup"
      aria-label="Send mode"
      className="mode-switch"
      style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}
    >
      {OPTIONS.map((option) => {
        const selected = decision.mode === option.mode;
        const disabled = option.mode === 'code' && !decision.canCode;
        return (
          <button
            key={option.mode}
            type="button"
            role="radio"
            aria-checked={selected}
            disabled={disabled}
            className="mode-option"
            data-mode={option.mode}
            onClick={() => onPick(option.mode)}
            style={{
              textAlign: 'left',
              border: selected ? '2px solid #E03E00' : '1px solid #E6E4DF',
              borderRadius: 12,
              background: selected ? 'rgba(224,62,0,0.06)' : '#FFFFFF',
              padding: '14px 14px',
              minHeight: 76,
              cursor: disabled ? 'not-allowed' : 'pointer',
              opacity: disabled ? 0.55 : 1,
              fontFamily: 'inherit',
            }}
          >
            <Text
              as="span"
              style={{ display: 'block', fontSize: 15, fontWeight: 600, color: '#141414' }}
            >
              {option.title}
              {decision.defaultMode === option.mode && !disabled ? (
                <span style={{ color: '#E03E00', fontSize: 12, fontWeight: 600 }}>
                  {'  '}suggested
                </span>
              ) : null}
            </Text>
            <Text
              as="span"
              style={{ display: 'block', fontSize: 12, color: '#6F6F6F', lineHeight: 1.45, marginTop: 4 }}
            >
              {disabled && decision.codeDisabledReason
                ? decision.codeDisabledReason
                : option.line}
            </Text>
          </button>
        );
      })}
    </div>
  );
}
