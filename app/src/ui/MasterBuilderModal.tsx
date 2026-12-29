import { useState } from "react";
import type { CertificateRecord } from "../state/gameTypes";
import { certificateFilename, renderCertificatePng } from "../certificates/CertificateRenderer";
import { saveCertificatePng } from "../platform/bridge";

export interface MasterBuilderModalProps {
  certificate: CertificateRecord;
  onBackToMap: () => void;
}

export function MasterBuilderModal({ certificate, onBackToMap }: MasterBuilderModalProps) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  const printCertificate = async () => {
    setBusy(true);
    setMessage("");
    try {
      const png = await renderCertificatePng(certificate);
      await saveCertificatePng(certificateFilename(certificate), png);
      setMessage("Your Master Builder certificate is ready to print!");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not create the certificate.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop finale-backdrop" role="presentation">
      <section className="game-modal master-builder-modal" role="dialog" aria-modal="true" aria-labelledby="master-builder-title">
        <div className="celebration-stars" aria-hidden="true">✦　★　✦　★　✦</div>
        <p className="eyebrow">6 of 6 job sites complete</p>
        <h2 id="master-builder-title">You’re a Master Builder!</h2>
        <p>You helped every crew finish the job. The whole town is celebrating, {certificate.playerName}!</p>
        <div className="modal-actions">
          <button type="button" className="button button-primary" onClick={printCertificate} disabled={busy}>
            {busy ? "Preparing certificate…" : "Print Master Builder Certificate"}
          </button>
          <button type="button" className="button button-secondary" onClick={onBackToMap}>Back to Map</button>
        </div>
        <p className="modal-status" aria-live="polite">{message}</p>
      </section>
    </div>
  );
}

export default MasterBuilderModal;
