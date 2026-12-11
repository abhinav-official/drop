import { Text } from '@astryxdesign/core/Text';
import {
  formatDuration,
  formatEta,
  formatPercent,
  formatSize,
  formatSpeed,
} from '../../../lib/format';
import type { TransportPath } from '../../../p2p/app-session';
import type { ResumeInfo } from '../../../p2p/transfer/sender';
import type { TransferStats } from '../../../p2p/transfer/stats';

interface TransferDetailProps {
  direction: 'upload' | 'download';
  path: TransportPath | null;
  stats: TransferStats | null;
  resume: ResumeInfo | null;
  notice: string | null;
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div
      style={{
        display: 'flex',
        justifyContent: 'space-between',
        gap: 12,
        fontSize: 13,
      }}
    >
      <span style={{ color: '#6F6F6F' }}>{label}</span>
      <span style={{ color: '#141414', fontWeight: 500, textAlign: 'right' }}>
        {value}
      </span>
    </div>
  );
}

/**
 * Live transfer detail, both sides: path, progress bar, percent,
 * bytes, current and average speed, ETA, elapsed duration.
 */
export function TransferDetail({
  direction,
  path,
  stats,
  resume,
  notice,
}: TransferDetailProps) {
  const percent = stats?.percent ?? 0;
  return (
    <div
      data-testid="transfer-detail"
      style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: 8 }}
    >
      <div style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 12 }}>
        <div
          style={{
            flex: 1,
            height: 6,
            borderRadius: 3,
            background: '#F0F0F0',
            overflow: 'hidden',
          }}
        >
          <div
            style={{
              height: '100%',
              background: '#E03E00',
              borderRadius: 3,
              transition: 'width 0.15s',
              width: `${percent}%`,
            }}
          />
        </div>
        <Text
          as="span"
          style={{ fontSize: 13, color: '#6F6F6F', minWidth: 48, textAlign: 'right' }}
        >
          {formatPercent(percent)}
        </Text>
      </div>
      <Row
        label="Path"
        value={
          path === 'direct'
            ? 'Direct connection'
            : path === 'relay'
              ? 'Sealed relay'
              : 'Connecting…'
        }
      />
      <Row
        label={direction === 'upload' ? 'Uploaded' : 'Downloaded'}
        value={
          stats
            ? `${formatSize(stats.bytesDone)} of ${formatSize(stats.totalBytes)}`
            : '—'
        }
      />
      <Row label="Speed now" value={formatSpeed(stats?.currentSpeedBps ?? 0)} />
      <Row label="Average speed" value={formatSpeed(stats?.averageSpeedBps ?? 0)} />
      <Row label="Time left" value={formatEta(stats?.etaSeconds ?? null)} />
      <Row
        label="Elapsed"
        value={stats ? formatDuration(stats.elapsedMs) : '0s'}
      />
      {resume?.resumed ? (
        <Row
          label="Resumed"
          value={`${formatSize(resume.haveBytes)} already held`}
        />
      ) : null}
      {notice ? (
        <Text
          as="p"
          style={{ fontSize: 12, color: '#6F6F6F', margin: 0, lineHeight: 1.45 }}
        >
          {notice}
        </Text>
      ) : null}
    </div>
  );
}
