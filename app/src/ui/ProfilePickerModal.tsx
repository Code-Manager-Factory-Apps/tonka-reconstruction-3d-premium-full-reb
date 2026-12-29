import React, { useState } from 'react';
import { SITE_IDS, type PlayerProfile } from '../state/gameTypes';

export interface ProfilePickerModalProps {
  readonly profiles: readonly PlayerProfile[];
  readonly activeProfileId: string;
  readonly onSelectProfile: (profileId: string) => void | Promise<void>;
  readonly onRenameProfile: (profileId: string, newName: string) => void | Promise<void>;
  readonly onResetProfile: (profileId: string) => void | Promise<void>;
  readonly onClose: () => void;
}

export const ProfilePickerModal: React.FC<ProfilePickerModalProps> = ({
  profiles,
  activeProfileId,
  onSelectProfile,
  onRenameProfile,
  onResetProfile,
  onClose,
}) => {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');
  const [confirmResetId, setConfirmResetId] = useState<string | null>(null);

  const startRename = (profile: PlayerProfile) => {
    setEditingId(profile.id);
    setDraftName(profile.name);
    setConfirmResetId(null);
  };

  const commitRename = async (profileId: string) => {
    await onRenameProfile(profileId, draftName);
    setEditingId(null);
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Choose Builder Profile"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      data-testid="profile-picker-modal"
    >
      <div className="modal-card">
        <div className="modal-header">
          <h2 className="modal-title">👷 Choose Builder Profile (4 Slots)</h2>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={onClose}
            data-testid="profile-modal-close"
          >
            ✕ Close (Esc)
          </button>
        </div>

        <div className="modal-body">
          <p style={{ margin: 0, color: '#cbd5e1', fontSize: '0.92rem' }}>
            Each family builder keeps their own Town Map stars, site progress, and earned
            certificates.
          </p>

          {profiles.map((profile) => {
            const isActive = profile.id === activeProfileId;
            const stars = SITE_IDS.filter((id) => profile.sites[id]?.completed).length;
            const isEditing = editingId === profile.id;
            const isConfirmingReset = confirmResetId === profile.id;

            return (
              <div
                key={profile.id}
                className={`profile-slot-card ${isActive ? 'profile-slot-active' : ''}`}
                data-testid={`profile-slot-${profile.slotIndex}`}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, flex: 1, minWidth: 200 }}>
                  <span
                    className="profile-avatar-dot"
                    style={{
                      backgroundColor: profile.avatarColor,
                      width: 26,
                      height: 26,
                    }}
                  />
                  {isEditing ? (
                    <form
                      style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}
                      onSubmit={(e) => {
                        e.preventDefault();
                        void commitRename(profile.id);
                      }}
                    >
                      <input
                        type="text"
                        className="text-input"
                        value={draftName}
                        maxLength={24}
                        autoFocus
                        onChange={(e) => setDraftName(e.target.value)}
                        aria-label={`Rename ${profile.name}`}
                        data-testid={`profile-rename-input-${profile.slotIndex}`}
                      />
                      <button
                        type="submit"
                        className="btn btn-success btn-sm"
                        data-testid={`profile-rename-save-${profile.slotIndex}`}
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => setEditingId(null)}
                      >
                        Cancel
                      </button>
                    </form>
                  ) : (
                    <div>
                      <div style={{ fontWeight: 800, fontSize: '1.05rem', color: '#fff' }}>
                        {profile.name}{' '}
                        {isActive && (
                          <span style={{ color: '#facc15', fontSize: '0.82rem' }}>(Active)</span>
                        )}
                      </div>
                      <div style={{ fontSize: '0.82rem', color: '#cbd5e1' }}>
                        ★ {stars}/6 Stars • 🏆 {profile.certificates.length} Certificates
                      </div>
                    </div>
                  )}
                </div>

                {!isEditing && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className={`btn btn-sm ${isActive ? 'btn-primary' : 'btn-blue'}`}
                      onClick={() => void onSelectProfile(profile.id)}
                      data-testid={`profile-select-${profile.slotIndex}`}
                    >
                      {isActive ? '✓ Selected' : 'Select'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => startRename(profile)}
                      data-testid={`profile-rename-${profile.slotIndex}`}
                    >
                      ✏️ Rename
                    </button>
                    {isConfirmingReset ? (
                      <>
                        <button
                          type="button"
                          className="btn btn-danger btn-sm"
                          onClick={() => {
                            setConfirmResetId(null);
                            void onResetProfile(profile.id);
                          }}
                          data-testid={`profile-reset-confirm-${profile.slotIndex}`}
                        >
                          Confirm Reset
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => setConfirmResetId(null)}
                        >
                          Cancel
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => setConfirmResetId(profile.id)}
                        data-testid={`profile-reset-${profile.slotIndex}`}
                      >
                        ↺ Reset
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
