import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SoundEngine } from './audio/SoundEngine';
import type { EngineContext } from './engine/EngineContext';
import type { VirtualControlKey } from './engine/InputController';
import type { QualityTier } from './engine/QualityManager';
import {
  isFullscreen,
  isTauriRuntime,
  openCertificateFolder,
  saveCertificatePng,
  toggleFullscreen,
} from './platform/bridge';
import type { SceneRegistry } from './scenes/SceneRegistry';
import {
  SITES_METADATA,
  type AppScreen,
  type CertificateRecord,
  type QualityLevel,
  type SiteId,
} from './state/gameTypes';
import { profileStore } from './state/profileStore';
import { createDefaultSaveDocument, type ProfileSaveDocument } from './state/saveSchema';
import type { PortableBundle } from './storage';
import { AboutModal } from './ui/AboutModal';
import {
  CanvasViewport,
  type ActiveSiteHandle,
  type CanvasViewportReadyPayload,
  type SiteRuntimeBridge,
} from './ui/CanvasViewport';
import { ProfilePickerModal } from './ui/ProfilePickerModal';
import { SettingsModal } from './ui/SettingsModal';
import { SiteHud, type SiteHudState } from './ui/SiteHud';
import { TitleScreen } from './ui/TitleScreen';
import { TownMapOverlay } from './ui/TownMapOverlay';

type ActiveModal = 'profiles' | 'settings' | 'about' | 'trophies' | null;

function renderCertificateToPng(cert: CertificateRecord): Promise<{
  dataUrl: string;
  pngBytes: Uint8Array;
}> {
  return new Promise((resolve, reject) => {
    const canvas = document.createElement('canvas');
    canvas.width = 1600;
    canvas.height = 1130;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      reject(new Error('Canvas 2D context unavailable'));
      return;
    }

    // Cream parchment background
    ctx.fillStyle = '#fffbeb';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Outer & inner construction gold borders
    ctx.strokeStyle = '#ca8a04';
    ctx.lineWidth = 28;
    ctx.strokeRect(36, 36, canvas.width - 72, canvas.height - 72);

    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 6;
    ctx.strokeRect(64, 64, canvas.width - 128, canvas.height - 128);

    // Header banner
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(120, 120, canvas.width - 240, 110);
    ctx.fillStyle = '#facc15';
    ctx.font = 'bold 44px "Trebuchet MS", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('TONKA RECONSTRUCTION 3D', canvas.width / 2, 188);

    // Certificate title
    ctx.fillStyle = '#78350f';
    ctx.font = 'bold 62px "Trebuchet MS", sans-serif';
    ctx.fillText(cert.title, canvas.width / 2, 340);

    // Awarded to
    ctx.fillStyle = '#334155';
    ctx.font = '32px "Segoe UI", sans-serif';
    ctx.fillText('PROUDLY AWARDED TO', canvas.width / 2, 435);

    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 84px "Trebuchet MS", sans-serif';
    ctx.fillText(cert.playerName, canvas.width / 2, 545);

    // Underline
    ctx.strokeStyle = '#eab308';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(380, 575);
    ctx.lineTo(canvas.width - 380, 575);
    ctx.stroke();

    // Description
    const subtitle =
      cert.awardId === 'master-builder'
        ? 'For completing all 6 Construction Town job sites!'
        : `For outstanding work at ${SITES_METADATA[cert.awardId]?.name ?? cert.awardId}`;
    ctx.fillStyle = '#334155';
    ctx.font = '34px "Segoe UI", sans-serif';
    ctx.fillText(subtitle, canvas.width / 2, 665);

    // Date
    const formattedDate = new Date(cert.awardedAt).toLocaleDateString(undefined, {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });
    ctx.fillStyle = '#475569';
    ctx.font = '28px "Segoe UI", sans-serif';
    ctx.fillText(`Awarded on ${formattedDate}`, canvas.width / 2, 745);

    // Gold Seal
    const sealX = canvas.width / 2;
    const sealY = 915;
    ctx.fillStyle = '#facc15';
    ctx.beginPath();
    ctx.arc(sealX, sealY, 92, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 8;
    ctx.strokeStyle = '#b45309';
    ctx.stroke();

    ctx.fillStyle = '#78350f';
    ctx.font = 'bold 34px "Trebuchet MS", sans-serif';
    ctx.fillText('★ GOLD ★', sealX, sealY - 4);
    ctx.font = 'bold 24px "Trebuchet MS", sans-serif';
    ctx.fillText('BUILDER SEAL', sealX, sealY + 34);

    const dataUrl = canvas.toDataURL('image/png');
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error('Failed to encode certificate PNG'));
        return;
      }
      void blob.arrayBuffer().then((buf) => {
        resolve({ dataUrl, pngBytes: new Uint8Array(buf) });
      });
    }, 'image/png');
  });
}

function createInitialSiteHud(siteId: SiteId): SiteHudState {
  const meta = SITES_METADATA[siteId];
  return {
    siteId,
    title: meta.name,
    progressLabel: 'Progress',
    progressCurrent: 0,
    progressTarget: meta.totalSteps,
    hint: meta.hint,
    won: false,
    showDriveControls: siteId !== 'garage',
    actions: [],
  };
}

export const App: React.FC = () => {
  const [saveDoc, setSaveDoc] = useState<ProfileSaveDocument>(() => createDefaultSaveDocument());
  const [screen, setScreen] = useState<AppScreen>('title');
  const [activeSiteId, setActiveSiteId] = useState<SiteId>('garage');
  const [activeModal, setActiveModal] = useState<ActiveModal>(null);
  const [hoveredSiteId, setHoveredSiteId] = useState<SiteId | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [autoQualityDrop, setAutoQualityDrop] = useState(true);
  const [siteHud, setSiteHud] = useState<SiteHudState>(() => createInitialSiteHud('garage'));
  const [activeCertificate, setActiveCertificate] = useState<CertificateRecord | null>(null);
  const [certPreviewUrl, setCertPreviewUrl] = useState<string | null>(null);
  const [certStatusMsg, setCertStatusMsg] = useState<string | null>(null);
  const [masterUnlockedJustNow, setMasterUnlockedJustNow] = useState(false);

  const engineRef = useRef<EngineContext | null>(null);
  const registryRef = useRef<SceneRegistry | null>(null);
  const soundEngineRef = useRef<SoundEngine | null>(null);
  if (!soundEngineRef.current) {
    soundEngineRef.current = new SoundEngine(false);
  }
  const soundEngine = soundEngineRef.current;

  // Initialize profileStore & subscribe
  useEffect(() => {
    let mounted = true;
    const unsub = profileStore.subscribe((doc) => {
      if (mounted) setSaveDoc(doc);
    });
    void profileStore.init().then((doc) => {
      if (!mounted) return;
      setSaveDoc(doc);
      const active = doc.profiles.find((p) => p.id === doc.activeProfileId) ?? doc.profiles[0];
      soundEngine.setMuted(active.settings.muted);
      engineRef.current?.quality.setTier(active.settings.quality);
    });
    void isFullscreen().then((fs) => {
      if (mounted) setFullscreen(fs);
    });
    return () => {
      mounted = false;
      unsub();
    };
  }, [soundEngine]);

  // Dispose SoundEngine on unmount
  useEffect(() => {
    return () => {
      soundEngine.dispose();
    };
  }, [soundEngine]);

  // Unlock WebAudio on first user gesture
  useEffect(() => {
    const unlock = () => {
      void soundEngine.unlock();
    };
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, [soundEngine]);

  const activeProfile = useMemo(() => {
    return (
      saveDoc.profiles.find((p) => p.id === saveDoc.activeProfileId) ?? saveDoc.profiles[0]
    );
  }, [saveDoc]);

  const muted = activeProfile.settings.muted;
  const quality: QualityLevel = activeProfile.settings.quality;

  // Render certificate preview whenever activeCertificate changes
  useEffect(() => {
    if (!activeCertificate) {
      setCertPreviewUrl(null);
      setCertStatusMsg(null);
      return;
    }
    let active = true;
    void renderCertificateToPng(activeCertificate).then(({ dataUrl }) => {
      if (active) setCertPreviewUrl(dataUrl);
    });
    return () => {
      active = false;
    };
  }, [activeCertificate]);

  // Sync 3D SceneRegistry with active screen
  useEffect(() => {
    const registry = registryRef.current;
    if (!registry) return;

    if (screen === 'town-map') {
      soundEngine.stopParade();
      soundEngine.stopEngine();
      void registry.switchTo('town-map');
    } else if (screen === 'master-builder') {
      soundEngine.stopEngine();
      soundEngine.startParade();
      void registry.switchTo('master-builder');
    } else if (screen === 'site') {
      soundEngine.stopParade();
      if (registry.has(activeSiteId)) {
        void registry.switchTo(activeSiteId);
      }
    } else if (screen === 'title') {
      soundEngine.stopParade();
      soundEngine.stopEngine();
    }
  }, [screen, activeSiteId, soundEngine]);

  const handleBackNavigation = useCallback(() => {
    soundEngine.play('click');
    if (activeModal) {
      setActiveModal(null);
      return;
    }
    if (screen === 'site' || screen === 'certificate' || screen === 'master-builder') {
      setActiveCertificate(null);
      setMasterUnlockedJustNow(false);
      setScreen('town-map');
      return;
    }
    if (screen === 'town-map') {
      setScreen('title');
    }
  }, [activeModal, screen, soundEngine]);

  // Global Esc = Back
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        handleBackNavigation();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleBackNavigation]);

  const handleToggleMute = useCallback(() => {
    const nextMuted = !muted;
    soundEngine.setMuted(nextMuted);
    if (!nextMuted) {
      void soundEngine.unlock().then(() => soundEngine.play('click'));
    }
    void profileStore.updateSettings({ muted: nextMuted });
  }, [muted, soundEngine]);

  const handleToggleFullscreen = useCallback(async () => {
    soundEngine.play('click');
    const next = await toggleFullscreen();
    setFullscreen(next);
  }, [soundEngine]);

  const handleChangeQuality = useCallback(
    (tier: QualityTier) => {
      soundEngine.play('click');
      engineRef.current?.quality.setTier(tier);
      void profileStore.updateSettings({ quality: tier });
    },
    [soundEngine],
  );

  const handleToggleAutoDrop = useCallback((enabled: boolean) => {
    setAutoQualityDrop(enabled);
    engineRef.current?.quality.setAutoDropEnabled(enabled);
  }, []);

  const handleSelectProfile = useCallback(
    async (profileId: string) => {
      soundEngine.play('click');
      const doc = await profileStore.selectProfile(profileId);
      const next = doc.profiles.find((p) => p.id === doc.activeProfileId) ?? doc.profiles[0];
      soundEngine.setMuted(next.settings.muted);
      engineRef.current?.quality.setTier(next.settings.quality);
    },
    [soundEngine],
  );

  const handleRenameProfile = useCallback(async (profileId: string, newName: string) => {
    await profileStore.renameProfile(profileId, newName);
  }, []);

  const handleResetProfile = useCallback(async (profileId: string) => {
    await profileStore.resetProfile(profileId);
  }, []);

  const handleSelectSite = useCallback(
    (siteId: SiteId) => {
      soundEngine.play('click');
      setActiveSiteId(siteId);
      setSiteHud(createInitialSiteHud(siteId));
      setScreen('site');
    },
    [soundEngine],
  );

  const handleSiteWin = useCallback(async (siteId: SiteId) => {
    const result = await profileStore.completeSite(siteId);
    setActiveCertificate(result.certificate);
    setMasterUnlockedJustNow(result.masterBuilderAwarded || result.doc.profiles.some(
      (p) => p.id === result.doc.activeProfileId && p.masterBuilderUnlocked,
    ));
    setScreen('certificate');
  }, []);

  const siteBridge: SiteRuntimeBridge = useMemo(
    () => ({
      onHudChange: (hud) => setSiteHud(hud),
      onSiteWin: (wonSiteId) => {
        void handleSiteWin(wonSiteId);
      },
      soundEngine,
    }),
    [handleSiteWin, soundEngine],
  );

  const handleViewportReady = useCallback(
    ({ engine, registry }: CanvasViewportReadyPayload) => {
      engineRef.current = engine;
      registryRef.current = registry;
      engine.quality.setTier(activeProfile.settings.quality);
      engine.quality.setAutoDropEnabled(autoQualityDrop);
      if (screen === 'town-map') {
        void registry.switchTo('town-map');
      } else if (screen === 'master-builder') {
        void registry.switchTo('master-builder');
      } else if (screen === 'site' && registry.has(activeSiteId)) {
        void registry.switchTo(activeSiteId);
      }
    },
    [activeProfile.settings.quality, autoQualityDrop, screen, activeSiteId],
  );

  const handleSiteAction = useCallback(
    (actionId: string) => {
      soundEngine.play('click');
      const activeScene = engineRef.current?.getActiveScene() as ActiveSiteHandle | null;
      activeScene?.handleAction?.(actionId);
    },
    [soundEngine],
  );

  const handleResetSite = useCallback(() => {
    soundEngine.play('click');
    const activeScene = engineRef.current?.getActiveScene() as ActiveSiteHandle | null;
    if (activeScene?.reset) {
      activeScene.reset();
    } else {
      setSiteHud(createInitialSiteHud(activeSiteId));
    }
  }, [activeSiteId, soundEngine]);

  const handleVirtualControl = useCallback((control: VirtualControlKey, active: boolean) => {
    engineRef.current?.input.setVirtualControl(control, active);
  }, []);

  const handleDownloadCertificate = useCallback(async () => {
    if (!activeCertificate) return;
    soundEngine.play('click');
    try {
      const { pngBytes } = await renderCertificateToPng(activeCertificate);
      const filename = `${activeCertificate.playerName}-${activeCertificate.awardId}-certificate.png`;
      const result = await saveCertificatePng(filename, pngBytes);
      setCertStatusMsg(
        result.mode === 'tauri'
          ? `Saved to ${result.location}`
          : `Downloaded ${result.location}`,
      );
    } catch (err) {
      setCertStatusMsg(
        `Save failed: ${err instanceof Error ? err.message : 'Unknown error'}`,
      );
    }
  }, [activeCertificate, soundEngine]);

  const handleOpenCertFolder = useCallback(async () => {
    soundEngine.play('click');
    const opened = await openCertificateFolder();
    if (!opened) {
      setCertStatusMsg('Certificate folder export is available in the Windows desktop app.');
    }
  }, [soundEngine]);

  const handleExportBackup = useCallback(
    () => profileStore.exportBundle(),
    [],
  );

  const handleImportBackup = useCallback(
    async (bundle: PortableBundle<ProfileSaveDocument>) => {
      const doc = await profileStore.importBundle(bundle, 'replace');
      const next = doc.profiles.find((p) => p.id === doc.activeProfileId) ?? doc.profiles[0];
      soundEngine.setMuted(next.settings.muted);
      engineRef.current?.quality.setTier(next.settings.quality);
    },
    [soundEngine],
  );

  return (
    <div className="app-shell">
      {/* Persistent 3D WebGL Canvas Viewport */}
      <CanvasViewport
        initialQuality={quality}
        store={profileStore}
        soundEngine={soundEngine}
        siteBridge={siteBridge}
        onSelectSiteFrom3D={handleSelectSite}
        onHoverSiteFrom3D={setHoveredSiteId}
        onOpenMasterBuilderFrom3D={() => setScreen('master-builder')}
        onBackFromScene={handleBackNavigation}
        onReady={handleViewportReady}
      />

      {/* Screen 1: Title Screen */}
      {screen === 'title' && (
        <TitleScreen
          activeProfile={activeProfile}
          muted={muted}
          onPlay={() => {
            void soundEngine.unlock().then(() => soundEngine.play('click'));
            setScreen('town-map');
          }}
          onOpenProfiles={() => {
            soundEngine.play('click');
            setActiveModal('profiles');
          }}
          onToggleMute={handleToggleMute}
          onOpenSettings={() => {
            soundEngine.play('click');
            setActiveModal('settings');
          }}
          onOpenAbout={() => {
            soundEngine.play('click');
            setActiveModal('about');
          }}
        />
      )}

      {/* Screen 2: Town Map 6-Site Overlay */}
      {screen === 'town-map' && (
        <TownMapOverlay
          activeProfile={activeProfile}
          muted={muted}
          fullscreen={fullscreen}
          hoveredSiteId={hoveredSiteId}
          onSelectSite={handleSelectSite}
          onBackToTitle={() => {
            soundEngine.play('click');
            setScreen('title');
          }}
          onOpenProfiles={() => {
            soundEngine.play('click');
            setActiveModal('profiles');
          }}
          onOpenTrophyGallery={() => {
            soundEngine.play('click');
            setActiveModal('trophies');
          }}
          onOpenMasterBuilder={() => {
            soundEngine.play('fanfare');
            setScreen('master-builder');
          }}
          onOpenSettings={() => {
            soundEngine.play('click');
            setActiveModal('settings');
          }}
          onOpenAbout={() => {
            soundEngine.play('click');
            setActiveModal('about');
          }}
          onToggleMute={handleToggleMute}
          onToggleFullscreen={() => void handleToggleFullscreen()}
        />
      )}

      {/* Screen 3: In-Site HUD */}
      {screen === 'site' && (
        <SiteHud
          hud={siteHud}
          muted={muted}
          fullscreen={fullscreen}
          onBack={handleBackNavigation}
          onResetSite={handleResetSite}
          onToggleMute={handleToggleMute}
          onToggleFullscreen={() => void handleToggleFullscreen()}
          onAction={handleSiteAction}
          onVirtualControl={handleVirtualControl}
        />
      )}

      {/* Screen 4: Certificate Award Screen */}
      {screen === 'certificate' && activeCertificate && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Certificate Awarded"
          data-testid="certificate-screen"
        >
          <div className="modal-card" style={{ maxWidth: 740 }}>
            <div className="modal-header">
              <h2 className="modal-title">🏆 {activeCertificate.title}</h2>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={handleBackNavigation}
                data-testid="certificate-back-btn"
              >
                ← Town Map (Esc)
              </button>
            </div>
            <div className="modal-body">
              {certPreviewUrl && (
                <img
                  src={certPreviewUrl}
                  alt={activeCertificate.title}
                  className="certificate-preview"
                  data-testid="certificate-preview-img"
                />
              )}
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => void handleDownloadCertificate()}
                  data-testid="certificate-download-btn"
                >
                  ⬇ Download PNG Certificate
                </button>
                {isTauriRuntime() && (
                  <button
                    type="button"
                    className="btn btn-ghost"
                    onClick={() => void handleOpenCertFolder()}
                    data-testid="certificate-folder-btn"
                  >
                    📁 Open Certificate Folder
                  </button>
                )}
                {masterUnlockedJustNow && (
                  <button
                    type="button"
                    className="btn btn-blue"
                    onClick={() => {
                      setActiveCertificate(null);
                      setScreen('master-builder');
                    }}
                    data-testid="certificate-master-btn"
                  >
                    🎉 Launch Master Builder Parade!
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-success"
                  onClick={handleBackNavigation}
                  data-testid="certificate-continue-btn"
                >
                  ✓ Back to Town Map
                </button>
              </div>
              {certStatusMsg && (
                <p style={{ margin: 0, color: '#fde047', fontWeight: 700 }}>{certStatusMsg}</p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Screen 5: Master Builder 6/6 Finale Overlay */}
      {screen === 'master-builder' && (
        <div className="town-overlay" data-testid="master-builder-overlay">
          <div className="town-topbar">
            <div className="town-topbar-left">
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={handleBackNavigation}
                data-testid="master-back-btn"
              >
                ← Town Map (Esc)
              </button>
              <span className="site-hud-title">
                🎉 MASTER BUILDER FINALE — {activeProfile.name} (6/6 Stars!)
              </span>
            </div>
            <div className="town-topbar-right">
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => {
                  const masterCert =
                    activeProfile.certificates.find((c) => c.awardId === 'master-builder') ?? {
                      awardId: 'master-builder',
                      title: 'Master Builder Grand Certificate',
                      playerName: activeProfile.name,
                      awardedAt: new Date().toISOString(),
                    };
                  setActiveCertificate(masterCert);
                  setScreen('certificate');
                }}
                data-testid="master-view-cert-btn"
              >
                🏆 View Master Certificate
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={handleToggleMute}
                data-testid="master-sound-btn"
              >
                {muted ? '🔇' : '🔊'}
              </button>
            </div>
          </div>
          <div />
        </div>
      )}

      {/* Modals */}
      {activeModal === 'profiles' && (
        <ProfilePickerModal
          profiles={saveDoc.profiles}
          activeProfileId={activeProfile.id}
          onSelectProfile={handleSelectProfile}
          onRenameProfile={handleRenameProfile}
          onResetProfile={handleResetProfile}
          onClose={() => setActiveModal(null)}
        />
      )}

      {activeModal === 'settings' && (
        <SettingsModal
          muted={muted}
          quality={quality}
          autoQualityDrop={autoQualityDrop}
          currentFps={engineRef.current?.quality.getAverageFps() ?? 60}
          onToggleMute={handleToggleMute}
          onTestSound={() => {
            void soundEngine.unlock().then(() => soundEngine.play('nugget'));
          }}
          onChangeQuality={handleChangeQuality}
          onToggleAutoDrop={handleToggleAutoDrop}
          onExportBackup={handleExportBackup}
          onImportBackup={handleImportBackup}
          onClose={() => setActiveModal(null)}
        />
      )}

      {activeModal === 'about' && <AboutModal onClose={() => setActiveModal(null)} />}

      {activeModal === 'trophies' && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Trophy Gallery"
          onClick={(e) => {
            if (e.target === e.currentTarget) setActiveModal(null);
          }}
          data-testid="trophy-gallery-modal"
        >
          <div className="modal-card">
            <div className="modal-header">
              <h2 className="modal-title">🏆 {activeProfile.name}’s Trophy Gallery</h2>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setActiveModal(null)}
                data-testid="trophy-modal-close"
              >
                ✕ Close (Esc)
              </button>
            </div>
            <div className="modal-body">
              {activeProfile.certificates.length === 0 ? (
                <p style={{ margin: 0, color: '#cbd5e1' }}>
                  No certificates earned yet! Complete any job site on the Town Map to earn your
                  first gold certificate.
                </p>
              ) : (
                activeProfile.certificates.map((cert) => (
                  <div key={cert.awardId} className="profile-slot-card">
                    <div>
                      <div style={{ fontWeight: 800, color: '#facc15' }}>{cert.title}</div>
                      <div style={{ fontSize: '0.84rem', color: '#cbd5e1' }}>
                        Earned by {cert.playerName} on{' '}
                        {new Date(cert.awardedAt).toLocaleDateString()}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => {
                        setActiveModal(null);
                        setActiveCertificate(cert);
                        setScreen('certificate');
                      }}
                      data-testid={`trophy-view-${cert.awardId}`}
                    >
                      View / Download PNG
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
