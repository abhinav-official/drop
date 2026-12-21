import { LockIcon } from './BrandMark';
import type { TabLockState } from '../../../hooks/useBeforeUnload';

/**
 * Visible tab-lock warning during waiting and transfer. Layer
 * two of three: waiting copy, this chip, then the browser
 * beforeunload dialog on a close attempt. The chip never hides
 * behind a menu.
 */
export function TabLockChip({ state }: { state: TabLockState | null }) {
  if (!state) return null;
  return (
    <div className="tab-lock-chip" role="status" data-testid="tab-lock-chip">
      <LockIcon />
      {state.mode === 'waiting' ? (
        <span>Keep this tab open. The file lives in this tab.</span>
      ) : (
        <span>
          Tab locked open. Closing stops the transfer.
          {state.percent !== null ? (
            <>
              {' '}
              <span className="tab-lock-percent">
                {Math.round(state.percent)}%
              </span>
            </>
          ) : null}
        </span>
      )}
    </div>
  );
}
