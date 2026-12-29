import {
  MASTER_BUILDER_CERTIFICATE_TITLE,
  SITES_METADATA,
  type CertificateAwardId,
  type CertificateRecord,
} from "../state/gameTypes";

export const CERTIFICATE_WIDTH = 1600;
export const CERTIFICATE_HEIGHT = 1130;

export interface CertificateRenderData {
  awardId: CertificateAwardId;
  title?: string;
  playerName: string;
  awardedAt: string;
}

const BORDER_ASSET = "/assets/certificates/certificate-border.png";
const SEAL_ASSET = "/assets/certificates/gold-seal.png";
const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

function awardTitle(awardId: CertificateAwardId, title?: string): string {
  if (title?.trim()) return title.trim();
  return awardId === "master-builder" ? MASTER_BUILDER_CERTIFICATE_TITLE : SITES_METADATA[awardId].certificateTitle;
}

function siteName(awardId: CertificateAwardId): string {
  return awardId === "master-builder" ? "Master Builder Grand Award" : SITES_METADATA[awardId].name;
}

function formatAwardDate(value: string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return value || "Today";
  return new Intl.DateTimeFormat("en-US", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" }).format(date);
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = src;
  });
}

function roundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, radius: number): void {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, radius);
}

function drawVectorBorder(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = "#fffaf0";
  ctx.fillRect(0, 0, CERTIFICATE_WIDTH, CERTIFICATE_HEIGHT);
  ctx.fillStyle = "#f6ead0";
  ctx.fillRect(28, 28, CERTIFICATE_WIDTH - 56, CERTIFICATE_HEIGHT - 56);
  ctx.fillStyle = "#fffdf7";
  ctx.fillRect(48, 48, CERTIFICATE_WIDTH - 96, CERTIFICATE_HEIGHT - 96);

  ctx.strokeStyle = "#a96a19";
  ctx.lineWidth = 9;
  roundedRect(ctx, 38, 38, CERTIFICATE_WIDTH - 76, CERTIFICATE_HEIGHT - 76, 26);
  ctx.stroke();
  ctx.strokeStyle = "#e4b54e";
  ctx.lineWidth = 3;
  roundedRect(ctx, 62, 62, CERTIFICATE_WIDTH - 124, CERTIFICATE_HEIGHT - 124, 18);
  ctx.stroke();

  const corners = [[105, 105], [1495, 105], [105, 1025], [1495, 1025]] as const;
  ctx.fillStyle = "#d79b32";
  for (const [x, y] of corners) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(Math.PI / 4);
    ctx.fillRect(-18, -18, 36, 36);
    ctx.fillStyle = "#fffdf7";
    ctx.fillRect(-8, -8, 16, 16);
    ctx.restore();
    ctx.fillStyle = "#d79b32";
  }
}

function drawVectorSeal(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.shadowColor = "rgba(74, 45, 9, 0.25)";
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 8;
  ctx.fillStyle = "#bd7b18";
  ctx.beginPath();
  ctx.arc(0, 0, 95, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowColor = "transparent";
  ctx.fillStyle = "#eab943";
  ctx.beginPath();
  ctx.arc(0, 0, 83, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#fff1ae";
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(0, 0, 70, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = "#8d5510";
  ctx.font = "900 48px Georgia, serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("★", 0, -5);
  ctx.font = "700 14px Arial, sans-serif";
  ctx.fillText("TONKA BUILDER", 0, 43);
  ctx.restore();
}

async function canvasToPng(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((result) => result ? resolve(result) : reject(new Error("Certificate PNG encoding failed.")), "image/png");
  });
  const buffer = await blob.arrayBuffer();
  return new Uint8Array(buffer);
}

export function isValidCertificatePng(bytes: Uint8Array): boolean {
  return bytes.byteLength > PNG_SIGNATURE.length && PNG_SIGNATURE.every((byte, index) => bytes[index] === byte);
}

/** Renders a self-contained, 1600×1130 certificate PNG without network access. */
export async function renderCertificatePng(certificate: CertificateRenderData | CertificateRecord): Promise<Uint8Array> {
  if (typeof document === "undefined") throw new Error("Certificate rendering requires a browser canvas.");
  const canvas = document.createElement("canvas");
  canvas.width = CERTIFICATE_WIDTH;
  canvas.height = CERTIFICATE_HEIGHT;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas rendering is unavailable in this browser.");

  const [border, seal] = await Promise.all([loadImage(BORDER_ASSET), loadImage(SEAL_ASSET)]);
  if (border) ctx.drawImage(border, 0, 0, CERTIFICATE_WIDTH, CERTIFICATE_HEIGHT);
  else drawVectorBorder(ctx);

  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#24506b";
  ctx.font = "700 28px Arial, sans-serif";
  ctx.fillText("TONKA RECONSTRUCTION 3D", 800, 174);
  ctx.fillStyle = "#a96a19";
  ctx.font = "700 24px Arial, sans-serif";
  ctx.fillText("CERTIFICATE OF ACHIEVEMENT", 800, 226);

  ctx.fillStyle = "#213f51";
  ctx.font = "700 60px Georgia, serif";
  ctx.fillText(awardTitle(certificate.awardId, certificate.title), 800, 344, 1320);
  ctx.fillStyle = "#52616a";
  ctx.font = "30px Arial, sans-serif";
  ctx.fillText("This certifies that", 800, 450);

  ctx.fillStyle = "#152f41";
  ctx.font = "bold 76px Georgia, serif";
  ctx.fillText(certificate.playerName.trim() || "Builder", 800, 557, 1320);
  ctx.strokeStyle = "#d7a23c";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(330, 615);
  ctx.lineTo(1270, 615);
  ctx.stroke();

  ctx.fillStyle = "#52616a";
  ctx.font = "30px Arial, sans-serif";
  ctx.fillText("has completed the construction challenge", 800, 690);
  ctx.fillStyle = "#b36e12";
  ctx.font = "bold 46px Georgia, serif";
  ctx.fillText(siteName(certificate.awardId), 800, 760, 1290);
  ctx.fillStyle = "#52616a";
  ctx.font = "26px Arial, sans-serif";
  ctx.fillText(formatAwardDate(certificate.awardedAt), 800, 858);

  if (seal) ctx.drawImage(seal, 1315, 850, 185, 185);
  else drawVectorSeal(ctx, 1405, 942);

  ctx.fillStyle = "#24506b";
  ctx.font = "700 21px Arial, sans-serif";
  ctx.fillText("UNOFFICIAL FAN REMAKE", 800, 964);
  ctx.fillStyle = "#68747b";
  ctx.font = "16px Arial, sans-serif";
  ctx.fillText("Not affiliated with or endorsed by Hasbro.", 800, 995);

  const png = await canvasToPng(canvas);
  if (!isValidCertificatePng(png)) throw new Error("Certificate PNG validation failed.");
  return png;
}

export function certificateFilename(certificate: CertificateRenderData | CertificateRecord): string {
  const name = certificate.playerName.trim().replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "") || "builder";
  const award = certificate.awardId === "master-builder" ? "master-builder" : certificate.awardId;
  return `${name}-${award}-certificate.png`;
}
