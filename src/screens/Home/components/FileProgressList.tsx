import { Text } from '@astryxdesign/core/Text';
import { formatPercent, formatSize } from '../../../lib/format';
import type { FileProgress } from '../../../lib/file-progress';
import { AnimatedNumber } from './AnimatedNumber';

/**
 * One row per file in the set: name, size, state. Waiting stands
 * pale, moving carries its own percent, done carries a check. A
 * long shoot list scrolls inside its box; the modal never grows.
 */
export function FileProgressList({ files }: { files: FileProgress[] }) {
  if (files.length === 0) return null;
  return (
    <div
      data-testid="file-progress-list"
      className="file-list-scroll"
      style={{
        width: '100%',
        display: 'flex',
        flexDirection: 'column',
        gap: 4,
        maxHeight: 168,
        overflowY: 'auto',
        textAlign: 'left',
      }}
    >
      {files.map((file) => (
        <div
          key={file.id}
          data-file-state={file.state}
          className="file-row"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '6px 10px',
            border: '1px solid var(--drop-line)',
            borderRadius: 8,
            background: file.state === 'moving' ? 'color-mix(in srgb, var(--drop-accent) 5%, transparent)' : 'var(--drop-card)',
            opacity: file.state === 'waiting' ? 0.65 : 1,
          }}
        >
          <span
            aria-hidden="true"
            style={{
              width: 16,
              height: 16,
              flexShrink: 0,
              borderRadius: 8,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: 10,
              fontWeight: 700,
              color: 'var(--drop-on-accent)',
              background:
                file.state === 'done'
                  ? 'var(--drop-accent)'
                  : file.state === 'moving'
                    ? 'var(--drop-accent-soft)'
                    : 'var(--drop-dot-off)',
            }}
          >
            {file.state === 'done' ? '✓' : ''}
          </span>
          <Text
            as="span"
            style={{
              fontSize: 13,
              flex: 1,
              minWidth: 0,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
              color: 'var(--drop-ink)',
            }}
          >
            {file.name}
          </Text>
          <Text as="span" className="file-row-size" style={{ fontSize: 12, color: 'var(--drop-muted)', flexShrink: 0, fontVariantNumeric: 'tabular-nums' }}>
            {formatSize(file.size)}
          </Text>
          <Text
            as="span"
            style={{
              fontSize: 12,
              fontWeight: 600,
              flexShrink: 0,
              minWidth: 52,
              textAlign: 'right',
              fontVariantNumeric: 'tabular-nums',
              color:
                file.state === 'done'
                  ? 'var(--drop-accent)'
                  : file.state === 'moving'
                    ? 'var(--drop-ink)'
                    : 'var(--drop-faint)',
            }}
          >
            {file.state === 'done' ? (
              'Done'
            ) : file.state === 'moving' ? (
              <AnimatedNumber
                value={file.size > 0 ? (file.doneBytes / file.size) * 100 : 0}
                format={formatPercent}
              />
            ) : (
              'Waiting'
            )}
          </Text>
        </div>
      ))}
    </div>
  );
}
