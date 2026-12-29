import React, { useState } from 'react';
import { SITE_IDS, type PlayerProfile } from '../state/gameTypes';

export interface TitleScreenProps {
  readonly activeProfile: PlayerProfile;
  readonly muted: boolean;
  readonly onPlay: () => void;
  readonly onOpenProfiles: () => void;
  readonly onToggleMute: () => void;
  readonly onOpenSettings: () => void;
  readonly onOpenAbout: () => void;
}

export const LEGAL_DISCLAIMER =
  'Unofficial fan remake, not affiliated with or endorsed by Hasbro. Tonka Construction © 1996 Hasbro / Media Station.';

export const TitleScreen: React.FC<TitleScreenProps> = ({
  activeProfile,
  muted,
  onPlay,
  onOpenProfiles,
  onToggleMute,
  onOpenSettings,
  onOpenAbout,
}) => {
  const [imgFailed, setImgFailed] = useState(false);
  const completedCount = SITE_IDS.filter((id) => activeProfile.sites[id]?.completed).length;

  return (
    <div className="title-screen" data-testid="title-screen">
      {/* Original construction-site diorama background */}
      <div className="title-diorama-bg" aria-hidden="true">
        {!imgFailed ? (
          <img
            src="./assets/title-diorama.webp"
            alt=""
            className="title-diorama-img"
            onError={() => setImgFailed(true)}
          />
        ) : (
          <svg
            className="title-diorama-fallback"
            viewBox="0 0 1280 800"
            preserveAspectRatio="xMidYMid slice"
          >
            <defs>
              <linearGradient id="skyGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#0284c7" />
                <stop offset="55%" stopColor="#7dd3fc" />
                <stop offset="100%" stopColor="#fef3c7" />
              </linearGradient>
              <linearGradient id="hillGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#d97706" />
                <stop offset="100%" stopColor="#78350f" />
              </linearGradient>
            </defs>
            <rect width="1280" height="800" fill="url(#skyGrad)" />
            <circle cx="1050" cy="140" r="68" fill="#fde047" opacity="0.9" />
            <path d="M0 540 Q280 430 620 510 T1280 490 L1280 800 L0 800 Z" fill="#b45309" />
            <path d="M0 600 Q380 530 760 600 T1280 570 L1280 800 L0 800 Z" fill="url(#hillGrad)" />
            {/* Stylized Crane Silhouette */}
            <rect x="190" y="210" width="24" height="360" fill="#eab308" />
            <rect x="110" y="210" width="320" height="18" fill="#facc15" />
            <line x1="202" y1="160" x2="410" y2="210" stroke="#fef08a" strokeWidth="5" />
            <line x1="370" y1="228" x2="370" y2="335" stroke="#1e293b" strokeWidth="4" />
            <rect x="348" y="335" width="44" height="24" rx="4" fill="#ef4444" />
            {/* Stylized Dump Truck */}
            <rect x="780" y="540" width="170" height="72" rx="12" fill="#facc15" />
            <rect x="945" y="556" width="66" height="56" rx="10" fill="#f59e0b" />
            <rect x="960" y="566" width="38" height="24" rx="4" fill="#bae6fd" />
            <circle cx="825" cy="616" r="24" fill="#1e293b" />
            <circle cx="915" cy="616" r="24" fill="#1e293b" />
            <circle cx="980" cy="616" r="22" fill="#1e293b" />
          </svg>
        )}
      </div>

      {/* Top bar: Profile picker + Audio / Settings / About */}
      <div className="title-top-bar">
        <button
          type="button"
          className="profile-pill"
          onClick={onOpenProfiles}
          data-testid="title-profile-btn"
        >
          <span
            className="profile-avatar-dot"
            style={{ backgroundColor: activeProfile.avatarColor }}
          />
          <span>{activeProfile.name}</span>
          <span style={{ color: '#facc15' }}>★ {completedCount}/6</span>
        </button>

        <div className="title-actions-group">
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={onToggleMute}
            data-testid="title-sound-btn"
            aria-pressed={muted}
          >
            {muted ? '🔇 Sound: Off' : '🔊 Sound: On'}
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={onOpenSettings}
            data-testid="title-settings-btn"
          >
            ⚙️ Settings
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={onOpenAbout}
            data-testid="title-about-btn"
          >
            ℹ️ About
          </button>
        </div>
      </div>

      {/* Center Hero Card */}
      <div className="title-hero">
        <div className="hazard-stripe" />
        <div className="title-hero-body">
          <div className="title-badge">3D Construction Town Hub • 6 Job Sites</div>
          <h1 className="title-heading">TONKA RECONSTRUCTION 3D — Premium Fan Remake</h1>
          <p className="title-subtitle">
            Drive dozers, operate tower cranes, plow snowy mountain switchbacks, and earn all 6
            gold stars to unlock the Master Builder Parade!
          </p>
          <div className="title-cta-row">
            <button
              type="button"
              className="btn btn-primary btn-lg"
              onClick={onPlay}
              data-testid="title-play-btn"
            >
              🚧 Play Now
            </button>
            <button
              type="button"
              className="btn btn-blue"
              onClick={onOpenProfiles}
              data-testid="title-switch-profile-btn"
            >
              👷 Switch Builder ({activeProfile.name})
            </button>
          </div>
        </div>
        <div className="hazard-stripe" />
      </div>

      {/* Legal Disclaimer Footer */}
      <footer className="title-footer" data-testid="title-disclaimer">
        {LEGAL_DISCLAIMER}
      </footer>
    </div>
  );
};
