export type HomePanel = 'send' | 'receive';

interface PanelSwitchProps {
  active: HomePanel;
  onChange: (panel: HomePanel) => void;
}

/**
 * Mobile Send/Receive segmented switch with a sliding thumb.
 * Shows only under 860px (Home.css); desktop keeps both panels
 * side by side. Both panels stay mounted either way, so picked
 * files and typed codes survive a switch.
 */
export function PanelSwitch({ active, onChange }: PanelSwitchProps) {
  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      event.preventDefault();
      onChange(active === 'send' ? 'receive' : 'send');
    }
  };
  return (
    <div
      className="panel-switch"
      role="tablist"
      aria-label="Send or receive"
      data-active={active}
      onKeyDown={onKeyDown}
    >
      <span className="panel-switch-thumb" aria-hidden="true" />
      <button
        type="button"
        role="tab"
        aria-selected={active === 'send'}
        onClick={() => onChange('send')}
      >
        Send
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={active === 'receive'}
        onClick={() => onChange('receive')}
      >
        Receive
      </button>
    </div>
  );
}
