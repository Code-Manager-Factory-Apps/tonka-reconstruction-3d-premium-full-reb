import React, { useState } from 'react';
import {
  SITE_IDS,
  SITES_METADATA,
  type PlayerProfile,
  type SiteId,
} from '../state/gameTypes';

export interface TownMapOverlayProps {
  readonly activeProfile: PlayerProfile;
  readonly muted: boolean;
  readonly fullscreen: boolean;
  readonly hoveredSiteId: SiteId | null;
  readonly onSelectSite: (siteId: SiteId) => void;
  readonly onBackToTitle: () => void;
  readonly onOpenProfiles: () => void;
  readonly onOpenTrophyGallery: () => void;
  readonly onOpenMasterBuilder: () => void;
  readonly onOpenSettings: () => void;
  readonly onOpenAbout: () => void;
  readonly onToggleMute: () => void;
  readonly onToggleFullscreen: () => void;
}

const SITE_COLORS: Record<SiteId, { bg: string; accent: string; emoji: string }> = {
  garage: { bg: '#7f1d1d', accent: '#f87171', emoji: '🔧' },
  quarry: { bg: '#78350f', accent: '#fbbf24', emoji: '🪨' },
  road: { bg: '#1e3a8a', accent: '#60a5fa', emoji: '🛣️' },
  skyscraper: { bg: '#0c4a6e', accent: '#38bdf8', emoji: '🏗️' },
  snowplow: { bg: '#164e63', accent: '#a5f3fc', emoji: '❄️' },
  goldmine: { bg: '#713f12', accent: '#facc15', emoji: '⛏️' },
};

const SiteCardThumb: React.FC<{ siteId: SiteId; completed: boolean }> = ({
  siteId,
  completed,
}) => {
  const [imgFailed, setImgFailed] = useState(false);
  const style = SITE_COLORS[siteId];

  return (
    <div
      className="site-card-thumb"
      style={{
        background: `linear-gradient(135deg, ${style.bg}, #0f172a)`,
        border: `1px solid ${style.accent}55`,
      }}
    >
      {!imgFailed ? (
        <img
          src={`./assets/site-${siteId}.webp`}
          alt={SITES_METADATA[siteId].name}
          onError={() => setImgFailed(true)}
        />
      ) : (
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 2,
          }}
        >
          <span style={{ fontSize: '2rem', lineHeight: 1 }}>{style.emoji}</span>
          <span
            style={{
              fontSize: '0.68rem',
              fontWeight: 800,
              color: style.accent,
              textTransform: 'uppercase',
              letterSpacing: '0.06em',
            }}
          >
            Site {SITES_METADATA[siteId].order}
          </span>
        </div>
      )}

      {completed && (
        <span className="site-star-badge" data-testid={`site-star-${siteId}`}>
          ★ DONE
        </span>
      )}
    </div>
  );
};

export const TownMapOverlay: React.FC<TownMapOverlayProps> = ({
  activeProfile,
  muted,
  fullscreen,
  hoveredSiteId,
  onSelectSite,
  onBackToTitle,
  onOpenProfiles,
  onOpenTrophyGallery,
  onOpenMasterBuilder,
  onOpenSettings,
  onOpenAbout,
  onToggleMute,
  onToggleFullscreen,
}) => {
  const completedCount = SITE_IDS.filter((id) => activeProfile.sites[id]?.completed).length;
  const allCompleted = completedCount === SITE_IDS.length || activeProfile.masterBuilderUnlocked;

  return (
    <div className="town-overlay" data-testid="town-map-overlay">
      {/* Top Navigation & Status Bar */}
      <header className="town-topbar">
        <div className="town-topbar-left">
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={onBackToTitle}
            data-testid="map-back-btn"
          >
            ← Title (Esc)
          </button>

          <button
            type="button"
            className="profile-pill"
            onClick={onOpenProfiles}
            data-testid="map-profile-btn"
          >
            <span
              className="profile-avatar-dot"
              style={{ backgroundColor: activeProfile.avatarColor }}
            />
            <span>{activeProfile.name}</span>
          </button>

          <div className="star-counter-pill" data-testid="map-star-counter">
            <span>★</span>
            <span>
              {completedCount} / {SITE_IDS.length} Stars
            </span>
          </div>
        </div>

        <div className="town-topbar-right">
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={onOpenTrophyGallery}
            data-testid="map-trophy-btn"
          >
            🏆 Trophy Gallery ({activeProfile.certificates.length})
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={onToggleMute}
            data-testid="map-sound-btn"
            aria-pressed={muted}
          >
            {muted ? '🔇' : '🔊'}
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={onToggleFullscreen}
            data-testid="map-fullscreen-btn"
            title="Toggle Fullscreen"
          >
            {fullscreen ? '🗗 Window' : '⛶ Fullscreen'}
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={onOpenSettings}
            data-testid="map-settings-btn"
          >
            ⚙️ Settings
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={onOpenAbout}
            data-testid="map-about-btn"
          >
            ℹ️ About
          </button>
        </div>
      </header>

      {/* Bottom 6-Site Card Dock + Master Builder Finale Banner */}
      <section className="town-bottom-dock">
        {allCompleted && (
          <div className="master-builder-banner" data-testid="master-builder-banner">
            <div>
              <div style={{ fontWeight: 900, fontSize: '1.1rem' }}>
                🎉 All 6 Job Sites Complete — Master Builder Unlocked!
              </div>
              <div style={{ fontSize: '0.88rem', fontWeight: 600 }}>
                Launch the Confetti Vehicle Parade and view your Grand Certificate.
              </div>
            </div>
            <button
              type="button"
              className="btn btn-blue"
              onClick={onOpenMasterBuilder}
              data-testid="master-builder-btn"
            >
              🏆 Master Builder Parade!
            </button>
          </div>
        )}

        <div className="site-cards-grid">
          {SITE_IDS.map((siteId) => {
            const meta = SITES_METADATA[siteId];
            const progress = activeProfile.sites[siteId];
            const completed = Boolean(progress?.completed);
            const currentStep = completed ? meta.totalSteps : progress?.currentStep ?? 0;
            const totalPips = Math.min(12, Math.max(1, meta.totalSteps));
            const filledPips = Math.round((currentStep / meta.totalSteps) * totalPips);
            const isHovered = hoveredSiteId === siteId;

            return (
              <button
                key={siteId}
                type="button"
                className={`site-card ${completed ? 'site-card-completed' : ''}`}
                style={
                  isHovered
                    ? { borderColor: '#facc15', transform: 'translateY(-4px)' }
                    : undefined
                }
                onClick={() => onSelectSite(siteId)}
                data-testid={`site-card-${siteId}`}
              >
                <SiteCardThumb siteId={siteId} completed={completed} />
                <div className="site-card-title">
                  {meta.order}. {meta.name}
                </div>
                <div className="site-card-sub">{meta.subtitle}</div>
                <div
                  className="site-pips"
                  aria-label={`${currentStep} of ${meta.totalSteps} steps`}
                >
                  {Array.from({ length: totalPips }, (_, idx) => (
                    <span
                      key={idx}
                      className={`site-pip ${
                        idx < filledPips
                          ? completed
                            ? 'site-pip-done'
                            : 'site-pip-filled'
                          : ''
                      }`}
                    />
                  ))}
                </div>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
};
