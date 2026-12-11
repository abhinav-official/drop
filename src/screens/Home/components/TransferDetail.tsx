import { Text } from '@astryxdesign/core/Text';
import {
  formatDuration,
  formatEta,
  formatPercent,
  formatSize,
  formatSpeed,
} from '../../../lib/format';
import type { FileProgress } from '../../../lib/file-progress';
import type { ResumeInfo } from '../../../p2p/transfer/sender';
import type { TransferStats } from '../../../p2p/transfer/stats';
import { FileProgressList } from './FileProgressList';
import { TransferVisual, type TransferVisualPhase } from './TransferVisual';

interface TransferDetailProps {
  direction: 'upload' | 'download';
  stats: TransferStats | null;
  resume: ResumeInfo | null;
  notice: string | null;
  /** searching while waiting/connecting, flowing, done. */
  phase?: TransferVisualPhase;
  /** Per-file rows for the set. Empty until the set stands known. */
  files?: FileProgress[];
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div
      className="stat-row"
      style={{
        display: 'flex',
        justifyContent: 'space-between',
        gap: 12,
        fontSize: 13,
      }}
    >
      <span style={{ color: '#6F6F6F' }}>{label}</span>
      <span className="stat-value" style={{ color: '#141414', fontWeight: 500, textAlign: 'right' }}>
        {value}
      </span>
    </div>
  );
}

/**
 * Live transfer detail, both sides: the block-grid visual with
 * packets streaming at current speed, percent, bytes, current and
 * average speed, ETA, elapsed duration, and one row per file.
 * Browser to browser only (D-007), so no path row stands.
 */
export function TransferDetail({
  direction,
  stats,
  resume,
  notice,
  phase = 'flowing',
  files = [],
}: TransferDetailProps) {
  const percent = phase === 'done' ? 100 : (stats?.percent ?? 0);
  return (
    <div
      data-testid="transfer-detail"
      style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: 8 }}
    >
      <div style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 12 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <TransferVisual
            direction={direction}
            percent={percent}
            speedBps={stats?.currentSpeedBps ?? 0}
            phase={phase}
          />
        </div>
        <Text
          as="span"
          className="transfer-percent"
          style={{
            fontSize: 22,
            fontWeight: 700,
            color: '#141414',
            minWidth: 76,
            textAlign: 'right',
            fontVariantNumeric: 'tabular-nums',
          }}
        >
          {formatPercent(percent)}
        </Text>
      </div>
      <div className="transfer-stats">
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
      </div>
      <FileProgressList files={files} />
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
