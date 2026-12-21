import { Text } from '@astryxdesign/core/Text';
import type { ModeDecision, SendMode } from '../../../lib/mode';

interface ModeSwitchProps {
  decision: ModeDecision | null;
  selectedMode: SendMode;
  onPick: (mode: SendMode) => void;
}

const OPTIONS: Array<{
  mode: SendMode;
  title: string;
  line: string;
  trust: string;
}> = [
  {
    mode: 'direct',
    title: 'Direct',
    line: 'No size limit.',
    trust: 'Keep this tab open.',
  },
  {
    mode: 'code',
    title: 'Code',
    line: 'Up to 100 MB.',
    trust: 'Receiver can come later.',
  },
];

export function ModeSwitch({ decision, selectedMode, onPick }: ModeSwitchProps) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div
        role="radiogroup"
        aria-label="Send mode"
        className="mode-switch"
        style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}
      >
        {[...OPTIONS].reverse().map((option) => {
          const selected = (decision?.mode ?? selectedMode) === option.mode;
          const disabled = option.mode === 'code' && decision !== null && !decision.canCode;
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
                border: selected ? '2px solid var(--drop-accent)' : '1px solid var(--drop-line)',
                borderRadius: 12,
                background: selected ? 'color-mix(in srgb, var(--drop-accent) 6%, transparent)' : 'var(--drop-card)',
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
                    border: selected ? '2px solid var(--drop-accent)' : '2px solid var(--drop-dot-off)',
                    background: selected ? 'var(--drop-accent)' : 'var(--drop-card)',
                    color: 'var(--drop-on-accent)',
                    fontSize: 11,
                    lineHeight: '14px',
                    textAlign: 'center',
                    fontWeight: 700,
                  }}
                >
                  {selected ? '✓' : ''}
                </span>
                <Text as="span" style={{ fontSize: 15, fontWeight: 600, color: 'var(--drop-ink)' }}>
                  {option.title}
                </Text>
                {decision?.defaultMode === option.mode && !disabled ? (
                  <span
                    style={{
                      color: 'var(--drop-accent)',
                      background: 'color-mix(in srgb, var(--drop-accent) 10%, transparent)',
                      borderRadius: 999,
                      padding: '2px 8px',
                      fontSize: 11,
                      fontWeight: 700,
                    }}
                  >
                    Auto
                  </span>
                ) : null}
              </span>
              <Text
                as="span"
                style={{ display: 'block', fontSize: 12, color: 'var(--drop-ink-2)', lineHeight: 1.45, marginTop: 6 }}
              >
                {disabled && decision?.codeDisabledReason
                  ? decision.codeDisabledReason
                  : option.line}
              </Text>
              {!disabled ? (
                <Text
                  as="span"
                  style={{ display: 'block', fontSize: 12, color: 'var(--drop-ink-2)', lineHeight: 1.45, marginTop: 4 }}
                >
                  {option.trust}
                </Text>
              ) : null}
            </button>
          );
        })}
      </div>
      {decision && !decision.canCode ? (
        <Text as="p" role="status" style={{ fontSize: 12, color: 'var(--drop-ink-2)', margin: 0, lineHeight: 1.5 }}>
          Switched to Direct. Your files stay selected.
        </Text>
      ) : null}
    </div>
  );
}
