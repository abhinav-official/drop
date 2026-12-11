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
            border: '1px solid #E6E4DF',
            borderRadius: 8,
            background: file.state === 'moving' ? 'rgba(224,62,0,0.05)' : '#FFFFFF',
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
              color: '#FFFFFF',
              background:
                file.state === 'done'
                  ? '#E03E00'
                  : file.state === 'moving'
                    ? '#FF7A45'
                    : '#D8D5CF',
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
              color: '#141414',
            }}
          >
            {file.name}
          </Text>
          <Text as="span" className="file-row-size" style={{ fontSize: 12, color: '#6F6F6F', flexShrink: 0, fontVariantNumeric: 'tabular-nums' }}>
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
                  ? '#E03E00'
                  : file.state === 'moving'
                    ? '#141414'
                    : '#9A9A9A',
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
