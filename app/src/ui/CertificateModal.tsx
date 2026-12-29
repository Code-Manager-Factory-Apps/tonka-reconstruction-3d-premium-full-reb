import { useState } from "react";
import type { CertificateRecord } from "../state/gameTypes";
import { certificateFilename, renderCertificatePng } from "../certificates/CertificateRenderer";
import { openCertificateFolder, saveCertificatePng } from "../platform/bridge";

export interface CertificateModalProps {
  certificate: CertificateRecord;
  onBackToMap: () => void;
}

export function CertificateModal({ certificate, onBackToMap }: CertificateModalProps) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  const download = async () => {
    setBusy(true);
    setMessage("");
    try {
      const png = await renderCertificatePng(certificate);
      const result = await saveCertificatePng(certificateFilename(certificate), png);
      setMessage(result.mode === "tauri" ? "Certificate saved to Documents." : "Certificate download started.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not create the certificate.");
    } finally {
      setBusy(false);
    }
  };

  const openFolder = async () => {
    const opened = await openCertificateFolder();
    setMessage(opened ? "Certificate folder opened." : "Open Certificate Folder is available in the desktop app.");
  };

  return (
    <div className="modal-backdrop" role="presentation">
      <section className="game-modal certificate-modal" role="dialog" aria-modal="true" aria-labelledby="certificate-modal-title">
        <p className="eyebrow">Job complete</p>
        <h2 id="certificate-modal-title">You earned a certificate!</h2>
        <p><strong>{certificate.title}</strong> for {certificate.playerName}</p>
        <p className="modal-hint">Your printable certificate is ready whenever you are.</p>
        <div className="modal-actions">
          <button type="button" className="button button-primary" onClick={download} disabled={busy}>
            {busy ? "Preparing PNG…" : "Download PNG"}
          </button>
          <button type="button" className="button button-secondary" onClick={openFolder}>Open Certificate Folder</button>
          <button type="button" className="button button-quiet" onClick={onBackToMap}>Back to Map</button>
        </div>
        <p className="modal-status" aria-live="polite">{message}</p>
      </section>
    </div>
  );
}

export default CertificateModal;
