import React, { useState } from 'react';
import { UPSTREAM_RECONSTRUCTION_REPO } from '../platform/bridge';
import { LEGAL_DISCLAIMER } from './TitleScreen';

export interface AboutModalProps {
  readonly onClose: () => void;
}

export const AboutModal: React.FC<AboutModalProps> = ({ onClose }) => {
  const [copied, setCopied] = useState(false);

  const handleCopyRepoUrl = async () => {
    try {
      await navigator.clipboard.writeText(UPSTREAM_RECONSTRUCTION_REPO);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="About Tonka Reconstruction 3D"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      data-testid="about-modal"
    >
      <div className="modal-card">
        <div className="modal-header">
          <h2 className="modal-title">ℹ️ About Tonka Reconstruction 3D</h2>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={onClose}
            data-testid="about-modal-close"
          >
            ✕ Close (Esc)
          </button>
        </div>

        <div className="modal-body">
          <section className="modal-section">
            <h3>TONKA RECONSTRUCTION 3D — Premium Fan Remake</h3>
            <p>
              A 100% original, offline-first 3D reconstruction inspired by the 1996 PC classic.
              Every 3D vehicle, construction site, illustration, texture, and WebAudio sound
              effect is built from scratch.
            </p>
          </section>

          <section className="modal-section" data-testid="about-quackster-credit">
            <h3>🙏 Grounding Attribution: Quackster / TonkaReconstruction</h3>
            <p>
              This remake’s screen flow, mouse-first interactions, waypoint paths, and sound cues
              were studied from the open-source reverse-engineering toolkit at{' '}
              <a
                href={UPSTREAM_RECONSTRUCTION_REPO}
                target="_blank"
                rel="noopener noreferrer"
                style={{ color: '#facc15', fontWeight: 700 }}
              >
                {UPSTREAM_RECONSTRUCTION_REPO}
              </a>
              .
            </p>
            <p>
              <strong>Plain-English Patch Summary:</strong> The original 1996{' '}
              <code>TONKA.EXE</code> relied on Microsoft’s discontinued WinG graphics library
              (640×480 8-bit paletted surfaces) and legacy <code>Tonka.ini</code> paths.{' '}
              <code>Quackster/TonkaReconstruction</code> provides a custom <code>wing32.c</code>{' '}
              WinG-to-GDI compatibility shim DLL with an IAT hook to redirect{' '}
              <code>Tonka.ini</code>/saves, alongside Ghidra decompilation (223 functions) and
              Python parsers for <code>MODULE*.DAT</code>, <code>PATH*.BIN</code>,{' '}
              <code>CONT*.BIN</code>, and <code>*.POS</code> layouts—without shipping any
              copyrighted game assets.
            </p>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => void handleCopyRepoUrl()}
              data-testid="about-copy-repo-btn"
            >
              {copied ? '✓ Repo URL Copied!' : '📋 Copy Quackster Repo URL'}
            </button>
          </section>

          <div className="disclaimer-box" data-testid="about-disclaimer">
            {LEGAL_DISCLAIMER}
          </div>
        </div>
      </div>
    </div>
  );
};
