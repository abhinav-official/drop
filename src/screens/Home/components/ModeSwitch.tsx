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
  trust: string;
}> = [
  {
    mode: 'code',
    title: 'Code · One file',
    line: 'Up to 100 MB. We store it for 24 hours, then it deletes. Share the 6-letter code. You can close this tab.',
    trust: 'Anyone with the code can download it for 24 hours. Share it like a PIN.',
  },
  {
    mode: 'direct',
    title: 'Direct · Any size',
    line: 'Many files, no size limit. Peer to peer, browser to browser, nothing stored. Both people stay online. Share the full private link.',
    trust: 'Sealed end to end. The key stays in your link and never reaches our server.',
  },
];

export function ModeSwitch({ decision, onPick }: ModeSwitchProps) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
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
                opacity: disabled ? 0.65 : 1,
                fontFamily: 'inherit',
              }}
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <span
                  aria-hidden="true"
                  style={{
                    width: 18,
                    height: 18,
                    borderRadius: 9,
                    flexShrink: 0,
                    border: selected ? '2px solid #E03E00' : '2px solid #C9C4BC',
                    background: selected ? '#E03E00' : '#FFFFFF',
                    color: '#FFFFFF',
                    fontSize: 11,
                    lineHeight: '14px',
                    textAlign: 'center',
                    fontWeight: 700,
                  }}
                >
                  {selected ? '✓' : ''}
                </span>
                <Text as="span" style={{ fontSize: 15, fontWeight: 600, color: '#141414' }}>
                  {option.title}
                </Text>
                {decision.defaultMode === option.mode && !disabled ? (
                  <span
                    style={{
                      color: '#E03E00',
                      background: 'rgba(224,62,0,0.10)',
                      borderRadius: 999,
                      padding: '2px 8px',
                      fontSize: 11,
                      fontWeight: 700,
                    }}
                  >
                    Suggested
                  </span>
                ) : null}
              </span>
              <Text
                as="span"
                style={{ display: 'block', fontSize: 12, color: '#555555', lineHeight: 1.45, marginTop: 6 }}
              >
                {disabled && decision.codeDisabledReason
                  ? decision.codeDisabledReason
                  : option.line}
              </Text>
              {!disabled ? (
                <Text
                  as="span"
                  style={{ display: 'block', fontSize: 12, color: '#555555', lineHeight: 1.45, marginTop: 4 }}
                >
                  {option.trust}
                </Text>
              ) : null}
            </button>
          );
        })}
      </div>
      <Text as="p" style={{ fontSize: 12, color: '#555555', margin: 0, lineHeight: 1.5 }}>
        {decision.suggestedReason}
      </Text>
    </div>
  );
}
