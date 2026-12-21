
interface CodeInputProps {
  codeBoxes: string[];
  boxRefs: React.MutableRefObject<(HTMLInputElement | null)[]>;
  updateBox: (index: number, value: string) => void;
  handleBoxKeyDown: (index: number, e: React.KeyboardEvent<HTMLInputElement>) => void;
  handleBoxPaste: (e: React.ClipboardEvent<HTMLInputElement>) => void;
}

export function CodeInput({ codeBoxes, boxRefs, updateBox, handleBoxKeyDown, handleBoxPaste }: CodeInputProps) {
  return (
    <div className="code-input-row" style={{ display: 'flex', gap: 8, justifyContent: 'center' }}>
      {codeBoxes.map((v, i) => (
        <input
          key={i}
          ref={(el) => { boxRefs.current[i] = el; }}
          className="code-box"
          type="text"
          inputMode="text"
          autoComplete="one-time-code"
          maxLength={1}
          value={v}
          onChange={(e) => updateBox(i, e.target.value)}
          onKeyDown={(e) => handleBoxKeyDown(i, e)}
          onPaste={handleBoxPaste}
          aria-label={`Code character ${i + 1}`}
          style={{
            height: 56,
            padding: 0,
            border: '1px solid var(--drop-line)',
            borderRadius: 8,
            textAlign: 'center',
            fontSize: 24,
            fontWeight: 600,
            letterSpacing: '0.05em',
            textTransform: 'uppercase',
            background: 'var(--drop-card)',
            color: 'var(--drop-ink)',
            outline: 'none',
          }}
        />
      ))}
    </div>
  );
}