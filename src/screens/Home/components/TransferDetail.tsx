import type { ReactNode } from 'react';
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
import { AnimatedNumber } from './AnimatedNumber';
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

function Row({ label, value }: { label: string; value: ReactNode }) {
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
      <span style={{ color: 'var(--drop-muted)' }}>{label}</span>
      <span
        className="stat-value"
        style={{
          color: 'var(--drop-ink)',
          fontWeight: 500,
          textAlign: 'right',
          fontVariantNumeric: 'tabular-nums',
        }}
      >
        {value}
      </span>
    </div>
  );
}

/**
 * Live transfer detail, both sides: the block-grid visual with
 * packets streaming at current speed, big percent, rounded size,
 * current and average speed, time left, elapsed, and one row per
 * file. Every live number eases between stats ticks; the total
 * stands still. Browser to browser only (D-007), so no path row.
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
            fontSize: 28,
            fontWeight: 700,
            color: 'var(--drop-ink)',
            minWidth: 84,
            textAlign: 'right',
            fontVariantNumeric: 'tabular-nums',
          }}
        >
          <AnimatedNumber value={percent} format={formatPercent} />
        </Text>
      </div>
      <div className="transfer-stats">
        <Row
          label={direction === 'upload' ? 'Sent' : 'Received'}
          value={
            stats ? (
              <>
                <AnimatedNumber value={stats.bytesDone} format={formatSize} />
                {` of ${formatSize(stats.totalBytes)}`}
              </>
            ) : (
              '—'
            )
          }
        />
        <Row
          label="Speed now"
          value={
            <AnimatedNumber
              value={stats && stats.currentSpeedBps > 0 ? stats.currentSpeedBps : null}
              format={formatSpeed}
            />
          }
        />
        <Row
          label="Average speed"
          value={
            <AnimatedNumber
              value={stats && stats.averageSpeedBps > 0 ? stats.averageSpeedBps : null}
              format={formatSpeed}
            />
          }
        />
        <Row
          label="Time left"
          value={
            <AnimatedNumber
              value={stats?.etaSeconds ?? null}
              format={(seconds) => formatEta(seconds)}
            />
          }
        />
        <Row
          label="Elapsed"
          value={
            stats ? (
              <AnimatedNumber value={stats.elapsedMs} format={formatDuration} />
            ) : (
              '0s'
            )
          }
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
          style={{ fontSize: 12, color: 'var(--drop-muted)', margin: 0, lineHeight: 1.45 }}
        >
          {notice}
        </Text>
      ) : null}
    </div>
  );
}
