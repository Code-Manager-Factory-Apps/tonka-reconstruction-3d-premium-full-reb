import { useEffect, useState } from "react";
import type { CertificateRecord } from "../state/gameTypes";
import { certificateFilename, renderCertificatePng } from "../certificates/CertificateRenderer";
import { saveCertificatePng } from "../platform/bridge";

export interface CertificateGalleryModalProps {
  certificates: CertificateRecord[];
  onClose: () => void;
}

export function CertificateGalleryModal({ certificates, onClose }: CertificateGalleryModalProps) {
  const [selected, setSelected] = useState<CertificateRecord | null>(certificates[0] ?? null);
  const [previewUrl, setPreviewUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    let active = true;
    let objectUrl = "";
    setPreviewUrl("");
    if (selected) {
      void renderCertificatePng(selected).then((bytes) => {
        if (!active) return;
        objectUrl = URL.createObjectURL(new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)], { type: "image/png" }));
        setPreviewUrl(objectUrl);
      }).catch(() => {
        if (active) setMessage("Certificate preview could not be created.");
      });
    }
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [selected]);

  const reExport = async () => {
    if (!selected) return;
    setBusy(true);
    setMessage("");
    try {
      const png = await renderCertificatePng(selected);
      await saveCertificatePng(certificateFilename(selected), png);
      setMessage("Certificate download started.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not export the certificate.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" role="presentation">
      <section className="game-modal certificate-gallery-modal" role="dialog" aria-modal="true" aria-labelledby="certificate-gallery-title">
        <h2 id="certificate-gallery-title">Your Certificates</h2>
        {certificates.length === 0 ? <p>No certificates yet. Finish a job site to earn your first one!</p> : (
          <div className="certificate-gallery-layout">
            <nav aria-label="Earned certificates" className="certificate-list">
              {certificates.map((certificate) => (
                <button type="button" key={certificate.awardId} aria-pressed={selected?.awardId === certificate.awardId}
                  className="certificate-list-item" onClick={() => setSelected(certificate)}>
                  {certificate.title}
                </button>
              ))}
            </nav>
            <div className="certificate-preview-area">
              {selected && previewUrl ? <img className="certificate-preview" src={previewUrl} alt={`${selected.title} earned by ${selected.playerName}`} /> : <p>Preparing preview…</p>}
              {selected && <button type="button" className="button button-primary" onClick={reExport} disabled={busy}>
                {busy ? "Preparing PNG…" : "Download PNG Again"}
              </button>}
            </div>
          </div>
        )}
        <p className="modal-status" aria-live="polite">{message}</p>
        <div className="modal-actions"><button type="button" className="button button-secondary" onClick={onClose}>Close</button></div>
      </section>
    </div>
  );
}

export default CertificateGalleryModal;
