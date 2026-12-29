import React, { useEffect, useRef, useState } from 'react';
import type { QualityTier } from '../engine/QualityManager';
import {
  downloadClassicPatchDll,
  getClassicRunnerStatus,
  launchClassic1996,
  pickClassicGameFolder,
  UPSTREAM_RECONSTRUCTION_REPO,
  type ClassicRunnerStatus,
} from '../platform/bridge';
import type { QualityLevel } from '../state/gameTypes';
import type { ProfileSaveDocument } from '../state/saveSchema';
import type { PortableBundle } from '../storage';

export interface SettingsModalProps {
  readonly muted: boolean;
  readonly quality: QualityLevel;
  readonly autoQualityDrop: boolean;
  readonly currentFps: number;
  readonly onToggleMute: () => void;
  readonly onTestSound: () => void;
  readonly onChangeQuality: (tier: QualityTier) => void;
  readonly onToggleAutoDrop: (enabled: boolean) => void;
  readonly onExportBackup: () => Promise<PortableBundle<ProfileSaveDocument>>;
  readonly onImportBackup: (bundle: PortableBundle<ProfileSaveDocument>) => Promise<void>;
  readonly onClose: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  muted,
  quality,
  autoQualityDrop,
  currentFps,
  onToggleMute,
  onTestSound,
  onChangeQuality,
  onToggleAutoDrop,
  onExportBackup,
  onImportBackup,
  onClose,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [backupStatus, setBackupStatus] = useState<string | null>(null);
  const [classicStatus, setClassicStatus] = useState<ClassicRunnerStatus | null>(null);
  const [classicFolder, setClassicFolder] = useState<string>('');
  const [classicMessage, setClassicMessage] = useState<string | null>(null);
  const [classicBusy, setClassicBusy] = useState(false);

  useEffect(() => {
    let active = true;
    void getClassicRunnerStatus().then((status) => {
      if (active) setClassicStatus(status);
    });
    return () => {
      active = false;
    };
  }, []);

  const handleExport = async () => {
    try {
      const bundle = await onExportBackup();
      const json = JSON.stringify(bundle, null, 2);
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      try {
        const a = document.createElement('a');
        a.href = url;
        a.download = `tonka-reconstruction-backup-${new Date().toISOString().slice(0, 10)}.json`;
        a.rel = 'noopener';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
      } finally {
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
      setBackupStatus('Backup JSON exported successfully.');
    } catch (err) {
      setBackupStatus(
        `Export failed: ${err instanceof Error ? err.message : 'Unknown error'}`,
      );
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as PortableBundle<ProfileSaveDocument>;
      if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.records)) {
        throw new Error('Invalid backup bundle format.');
      }
      await onImportBackup(parsed);
      setBackupStatus('Backup restored! All 4 profiles updated.');
    } catch (err) {
      setBackupStatus(
        `Restore failed: ${err instanceof Error ? err.message : 'Invalid JSON file'}`,
      );
    }
  };

  const handlePickClassicFolder = async () => {
    setClassicMessage(null);
    const picked = await pickClassicGameFolder();
    if (picked) {
      setClassicFolder(picked);
      setClassicMessage(`Selected folder: ${picked}`);
    }
  };

  const handleDownloadPatchDll = async () => {
    setClassicBusy(true);
    setClassicMessage(null);
    try {
      const res = await downloadClassicPatchDll();
      if (res.ok) {
        setClassicMessage(`Downloaded WING32.dll from Quackster/TonkaReconstruction.`);
        const refreshed = await getClassicRunnerStatus();
        setClassicStatus(refreshed);
      } else {
        setClassicMessage(res.error ?? 'Could not download WING32.dll.');
      }
    } finally {
      setClassicBusy(false);
    }
  };

  const handleLaunchClassic = async () => {
    if (!classicFolder) {
      setClassicMessage('Pick your original TONKA.EXE folder first.');
      return;
    }
    setClassicBusy(true);
    setClassicMessage(null);
    try {
      const res = await launchClassic1996(classicFolder);
      setClassicMessage(
        res.ok
          ? 'Launched TONKA.EXE with Wing32 shim!'
          : res.error ?? 'Failed to launch TONKA.EXE.',
      );
    } finally {
      setClassicBusy(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Settings"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      data-testid="settings-modal"
    >
      <div className="modal-card">
        <div className="modal-header">
          <h2 className="modal-title">⚙️ Settings</h2>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={onClose}
            data-testid="settings-modal-close"
          >
            ✕ Close (Esc)
          </button>
        </div>

        <div className="modal-body">
          {/* Audio */}
          <section className="modal-section">
            <h3>🔊 Sound & Music</h3>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <button
                type="button"
                className={`btn btn-sm ${muted ? 'btn-danger' : 'btn-success'}`}
                onClick={onToggleMute}
                data-testid="settings-mute-btn"
              >
                {muted ? '🔇 Sound: Muted' : '🔊 Sound: Enabled'}
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={onTestSound}
                data-testid="settings-test-sound-btn"
              >
                🎵 Test Chime
              </button>
            </div>
          </section>

          {/* Graphics Quality */}
          <section className="modal-section">
            <h3>🖥️ Graphics Quality (Live)</h3>
            <p>
              Current rolling FPS: <strong>{Math.round(currentFps)} fps</strong> • Active:{' '}
              <strong style={{ textTransform: 'capitalize' }}>{quality}</strong>
            </p>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <div className="segmented-group" role="group" aria-label="Quality Level">
                {(['high', 'medium', 'low'] as const).map((tier) => (
                  <button
                    key={tier}
                    type="button"
                    className={`btn btn-sm ${quality === tier ? 'btn-primary' : 'btn-ghost'}`}
                    onClick={() => onChangeQuality(tier)}
                    data-testid={`settings-quality-${tier}`}
                  >
                    {tier === 'high' ? 'High' : tier === 'medium' ? 'Medium' : 'Low'}
                  </button>
                ))}
              </div>
              <button
                type="button"
                className={`btn btn-sm ${autoQualityDrop ? 'btn-blue' : 'btn-ghost'}`}
                onClick={() => onToggleAutoDrop(!autoQualityDrop)}
                data-testid="settings-auto-drop-btn"
              >
                {autoQualityDrop ? '✓ Auto-Drop: On' : 'Auto-Drop: Off'}
              </button>
            </div>
          </section>

          {/* Portable JSON Backup / Restore */}
          <section className="modal-section">
            <h3>💾 Portable Save Backup & Restore</h3>
            <p>Export all 4 builder profiles and certificates to a JSON file, or restore one.</p>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-blue btn-sm"
                onClick={() => void handleExport()}
                data-testid="settings-export-btn"
              >
                ⬇ Export Backup (.json)
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => fileInputRef.current?.click()}
                data-testid="settings-import-btn"
              >
                ⬆ Restore Backup (.json)
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                style={{ display: 'none' }}
                onChange={(e) => void handleImportFile(e)}
                data-testid="settings-import-input"
              />
            </div>
            {backupStatus && (
              <p style={{ marginTop: 8, color: '#fde047' }} data-testid="settings-backup-status">
                {backupStatus}
              </p>
            )}
          </section>

          {/* Optional 1996 Original Copy Panel */}
          <section className="modal-section" data-testid="settings-classic-panel">
            <h3>💿 Optional: Play Your Own 1996 Original Copy</h3>
            <p>
              If you own a legal copy of 1996 <em>Tonka Construction</em> (<code>TONKA.EXE</code> +{' '}
              <code>DATA/</code>), you can run it using the open-source Wing32 compatibility shim
              from{' '}
              <span style={{ color: '#facc15', fontWeight: 700 }}>
                {classicStatus?.upstreamRepoUrl ?? UPSTREAM_RECONSTRUCTION_REPO}
              </span>
              . No original Hasbro/Media Station files are bundled with this app.
            </p>

            {classicStatus?.supported ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 8 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={classicBusy}
                    onClick={() => void handlePickClassicFolder()}
                    data-testid="classic-pick-folder-btn"
                  >
                    📁 Pick TONKA.EXE Folder
                  </button>
                  <button
                    type="button"
                    className="btn btn-blue btn-sm"
                    disabled={classicBusy}
                    onClick={() => void handleDownloadPatchDll()}
                    data-testid="classic-download-dll-btn"
                  >
                    {classicStatus.hasPatchDll
                      ? '✓ WING32.dll Ready (Re-download)'
                      : '⬇ Fetch WING32.dll from Quackster Repo'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={classicBusy || !classicFolder}
                    onClick={() => void handleLaunchClassic()}
                    data-testid="classic-launch-btn"
                  >
                    ▶ Launch 1996 TONKA.EXE
                  </button>
                </div>
                {classicMessage && (
                  <p style={{ color: '#fde047', marginTop: 4 }}>{classicMessage}</p>
                )}
              </div>
            ) : (
              <p style={{ color: '#cbd5e1', fontSize: '0.85rem' }}>
                {classicStatus?.instructions ??
                  'Use the Windows desktop app or follow the Wing32 patch instructions at github.com/Quackster/TonkaReconstruction to run your own legal TONKA.EXE copy.'}
              </p>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
