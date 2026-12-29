import React from 'react';
import type { VirtualControlKey } from '../engine/InputController';
import type { SiteId } from '../state/gameTypes';

export interface HudActionButton {
  readonly id: string;
  readonly label: string;
  readonly active?: boolean;
  readonly disabled?: boolean;
  readonly highlight?: boolean;
}

export interface SiteHudState {
  readonly siteId: SiteId;
  readonly title: string;
  readonly progressLabel: string;
  readonly progressCurrent: number;
  readonly progressTarget: number;
  readonly hint: string;
  readonly won: boolean;
  readonly showDriveControls: boolean;
  readonly actions: readonly HudActionButton[];
}

export interface SiteHudProps {
  readonly hud: SiteHudState;
  readonly muted: boolean;
  readonly fullscreen: boolean;
  readonly onBack: () => void;
  readonly onResetSite: () => void;
  readonly onToggleMute: () => void;
  readonly onToggleFullscreen: () => void;
  readonly onAction: (actionId: string) => void;
  readonly onVirtualControl: (control: VirtualControlKey, active: boolean) => void;
}

export const SiteHud: React.FC<SiteHudProps> = ({
  hud,
  muted,
  fullscreen,
  onBack,
  onResetSite,
  onToggleMute,
  onToggleFullscreen,
  onAction,
  onVirtualControl,
}) => {
  const bindHold = (control: VirtualControlKey) => ({
    onPointerDown: (e: React.PointerEvent) => {
      e.preventDefault();
      onVirtualControl(control, true);
    },
    onPointerUp: () => onVirtualControl(control, false),
    onPointerLeave: () => onVirtualControl(control, false),
    onPointerCancel: () => onVirtualControl(control, false),
  });

  return (
    <div className="site-hud" data-testid="site-hud">
      {/* Top HUD Bar + Hint */}
      <div className="site-hud-top">
        <div className="site-hud-bar">
          <div className="site-hud-title-group">
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={onBack}
              data-testid="site-back-btn"
            >
              ← Back (Esc)
            </button>
            <span className="site-hud-title" data-testid="site-hud-title">
              {hud.title}
            </span>
            <span className="site-counter-pill" data-testid="site-hud-counter">
              {hud.progressLabel}: {hud.progressCurrent} / {hud.progressTarget}
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-orange btn-sm"
              onClick={onResetSite}
              data-testid="site-reset-btn"
            >
              ↺ Reset Site
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={onToggleMute}
              data-testid="site-sound-btn"
              aria-pressed={muted}
            >
              {muted ? '🔇' : '🔊'}
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={onToggleFullscreen}
              data-testid="site-fullscreen-btn"
              title="Toggle Fullscreen"
            >
              {fullscreen ? '🗗' : '⛶'}
            </button>
          </div>
        </div>

        <div className="site-hint-bar" data-testid="site-hud-hint">
          💡 {hud.hint}
        </div>
      </div>

      {/* Bottom Tool Tray + On-Screen Drive / Crane Controls */}
      <div className="site-hud-bottom">
        <div className="site-tools-tray" data-testid="site-tools-tray">
          {hud.actions.map((action) => (
            <button
              key={action.id}
              type="button"
              disabled={action.disabled}
              className={`btn btn-sm ${
                action.active
                  ? 'btn-primary'
                  : action.highlight
                    ? 'btn-success'
                    : 'btn-ghost'
              }`}
              onClick={() => onAction(action.id)}
              data-testid={`site-action-${action.id}`}
            >
              {action.label}
            </button>
          ))}
        </div>

        {hud.showDriveControls && (
          <div className="drive-pad" data-testid="site-drive-pad">
            <div className="drive-dpad">
              <button
                type="button"
                className="drive-btn drive-btn-up"
                aria-label="Drive Forward / Gas"
                data-testid="drive-forward-btn"
                {...bindHold('forward')}
              >
                ▲
              </button>
              <button
                type="button"
                className="drive-btn drive-btn-left"
                aria-label="Steer Left"
                data-testid="drive-left-btn"
                {...bindHold('left')}
              >
                ◀
              </button>
              <button
                type="button"
                className="drive-btn drive-btn-down"
                aria-label="Reverse / Brake"
                data-testid="drive-backward-btn"
                {...bindHold('backward')}
              >
                ▼
              </button>
              <button
                type="button"
                className="drive-btn drive-btn-right"
                aria-label="Steer Right"
                data-testid="drive-right-btn"
                {...bindHold('right')}
              >
                ▶
              </button>
            </div>

            <button
              type="button"
              className="btn btn-primary drive-action-btn"
              data-testid="drive-action-btn"
              {...bindHold('action')}
            >
              ⚡ WORK
              <span style={{ fontSize: '0.7rem', opacity: 0.8 }}>(Space)</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
