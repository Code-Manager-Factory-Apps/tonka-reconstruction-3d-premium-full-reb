/**
 * Unified Native (Tauri v2) + Standalone Web Platform Bridge.
 * Every Tauri invoke/API call is strictly guarded behind:
 *   typeof window !== "undefined" && "__TAURI_INTERNALS__" in window
 * so the standalone web build runs 100% offline with zero runtime errors.
 */

export const isTauriRuntime = (): boolean =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

interface TauriInternals {
  invoke?: <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
}

async function invokeTauri<T = unknown>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  if (!isTauriRuntime()) {
    throw new Error(`Tauri runtime unavailable for command: ${cmd}`);
  }
  const internals = (window as unknown as { __TAURI_INTERNALS__?: TauriInternals }).__TAURI_INTERNALS__;
  if (!internals || typeof internals.invoke !== "function") {
    throw new Error(`Tauri invoke bridge unavailable for command: ${cmd}`);
  }
  return internals.invoke<T>(cmd, args);
}

// ---------------------------------------------------------------------------
// Native Key-Value Store (used by Tier 1 LocalShareAdapter when in Tauri)
// ---------------------------------------------------------------------------

export async function readNativeStore<T = unknown>(key: string): Promise<T | null> {
  if (!isTauriRuntime()) return null;
  try {
    const raw = await invokeTauri<string | null>("store_get", { key });
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export async function writeNativeStore<T = unknown>(key: string, value: T): Promise<boolean> {
  if (!isTauriRuntime()) return false;
  try {
    await invokeTauri<void>("store_set", { key, value: JSON.stringify(value) });
    return true;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Certificate PNG Export & Folder Open
// ---------------------------------------------------------------------------

export interface SaveCertificateResult {
  saved: boolean;
  location: string;
  mode: "tauri" | "web";
}

export function sanitizeCertificateFilename(filename: string): string {
  const base = filename
    .replace(/[/\\?%*:|"<>]/g, "-")
    .replace(/\.\.+/g, ".")
    .trim();
  const nonEmpty = base.length > 0 ? base : "tonka-certificate";
  return nonEmpty.toLowerCase().endsWith(".png") ? nonEmpty : `${nonEmpty}.png`;
}

export async function saveCertificatePng(
  filename: string,
  pngBytes: Uint8Array,
): Promise<SaveCertificateResult> {
  const safeName = sanitizeCertificateFilename(filename);

  if (isTauriRuntime()) {
    const savedPath = await invokeTauri<string>("save_certificate_png", {
      filename: safeName,
      bytes: Array.from(pngBytes),
    });
    return { saved: true, location: savedPath, mode: "tauri" };
  }

  // Web fallback: trigger browser Blob download
  if (typeof document !== "undefined" && typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
    const copy = new Uint8Array(pngBytes.byteLength);
    copy.set(pngBytes);
    const blob = new Blob([copy.buffer], { type: "image/png" });
    const url = URL.createObjectURL(blob);
    try {
      const link = document.createElement("a");
      link.href = url;
      link.download = safeName;
      link.rel = "noopener";
      link.style.display = "none";
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } finally {
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  }

  return { saved: true, location: safeName, mode: "web" };
}

export async function openCertificateFolder(): Promise<boolean> {
  if (!isTauriRuntime()) {
    return false;
  }
  try {
    await invokeTauri<void>("open_certificate_folder");
    return true;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Window Fullscreen Toggle
// ---------------------------------------------------------------------------

export async function isFullscreen(): Promise<boolean> {
  if (isTauriRuntime()) {
    try {
      return await invokeTauri<boolean>("is_fullscreen");
    } catch {
      // Fallback to DOM check
    }
  }
  return typeof document !== "undefined" && Boolean(document.fullscreenElement);
}

export async function toggleFullscreen(): Promise<boolean> {
  if (isTauriRuntime()) {
    try {
      return await invokeTauri<boolean>("toggle_fullscreen");
    } catch {
      // Fallback to DOM API if command is unavailable
    }
  }

  if (typeof document === "undefined") return false;
  try {
    if (document.fullscreenElement) {
      await document.exitFullscreen();
      return false;
    }
    if (document.documentElement?.requestFullscreen) {
      await document.documentElement.requestFullscreen();
      return true;
    }
  } catch {
    // Ignore fullscreen permission errors in headless/restricted contexts
  }
  return Boolean(document.fullscreenElement);
}

// ---------------------------------------------------------------------------
// Optional Lane: 1996 Original Copy Runner (Windows Desktop Opt-In)
// ---------------------------------------------------------------------------

export const UPSTREAM_RECONSTRUCTION_REPO = "https://github.com/Quackster/TonkaReconstruction";

export interface ClassicRunnerStatus {
  supported: boolean;
  platform: string;
  hasPatchDll: boolean;
  upstreamRepoUrl: string;
  instructions: string;
}

export interface ClassicActionResult {
  ok: boolean;
  path?: string;
  error?: string;
}

const WEB_CLASSIC_INSTRUCTIONS =
  "To run your own legal 1996 Tonka Construction copy (TONKA.EXE + DATA/), use the Windows desktop app or follow the Wing32 patch instructions in Quackster/TonkaReconstruction.";

export async function getClassicRunnerStatus(): Promise<ClassicRunnerStatus> {
  if (isTauriRuntime()) {
    try {
      return await invokeTauri<ClassicRunnerStatus>("classic_runner_status");
    } catch {
      // Fall through to safe default
    }
  }
  return {
    supported: false,
    platform: "web",
    hasPatchDll: false,
    upstreamRepoUrl: UPSTREAM_RECONSTRUCTION_REPO,
    instructions: WEB_CLASSIC_INSTRUCTIONS,
  };
}

export async function pickClassicGameFolder(): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  try {
    return await invokeTauri<string | null>("pick_classic_folder");
  } catch {
    return null;
  }
}

export async function downloadClassicPatchDll(): Promise<ClassicActionResult> {
  if (!isTauriRuntime()) {
    return {
      ok: false,
      error: "Downloading the Wing32 compatibility shim is only available in the Windows desktop app.",
    };
  }
  try {
    const path = await invokeTauri<string>("download_classic_patch_dll");
    return { ok: true, path };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function launchClassic1996(folderPath: string): Promise<ClassicActionResult> {
  if (!isTauriRuntime()) {
    return {
      ok: false,
      error: "Launching TONKA.EXE is only available in the Windows desktop app.",
    };
  }
  try {
    await invokeTauri<void>("launch_classic_1996", { folderPath });
    return { ok: true, path: folderPath };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
