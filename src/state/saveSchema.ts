/**
 * Versioned Save Schema (schemaVersion: 1) for Tonka Reconstruction 3D.
 * Enforces 4 isolated family profile slots, strict per-awardId certificate deduplication,
 * and safe validation/migration of imported or persisted save documents.
 */
import {
  MASTER_BUILDER_CERTIFICATE_TITLE,
  SITE_IDS,
  SITES_METADATA,
  type CertificateAwardId,
  type CertificateRecord,
  type PlayerProfile,
  type ProfileSettings,
  type QualityLevel,
  type SiteId,
  type SiteProgress,
} from "./gameTypes";

export const SAVE_SCHEMA_VERSION = 1 as const;
export const PROFILE_SLOT_COUNT = 4 as const;
export const PROFILE_SLOT_IDS = ["profile-1", "profile-2", "profile-3", "profile-4"] as const;

const DEFAULT_AVATAR_COLORS = ["#F59E0B", "#2563EB", "#10B981", "#EF4444"] as const;

export interface ProfileSaveDocument {
  schemaVersion: typeof SAVE_SCHEMA_VERSION;
  activeProfileId: string;
  profiles: PlayerProfile[];
  updatedAt: string;
}

export function sanitizeProfileName(name: string, fallback: string): string {
  const cleaned = name.replace(/[\r\n\t]+/g, " ").trim().slice(0, 24);
  return cleaned.length > 0 ? cleaned : fallback;
}

export function createEmptySiteProgress(siteId: SiteId): SiteProgress {
  return {
    completed: false,
    currentStep: 0,
    totalSteps: SITES_METADATA[siteId].totalSteps,
  };
}

export function createDefaultSitesProgress(): Record<SiteId, SiteProgress> {
  return {
    garage: createEmptySiteProgress("garage"),
    quarry: createEmptySiteProgress("quarry"),
    road: createEmptySiteProgress("road"),
    skyscraper: createEmptySiteProgress("skyscraper"),
    snowplow: createEmptySiteProgress("snowplow"),
    goldmine: createEmptySiteProgress("goldmine"),
  };
}

export function createDefaultSettings(): ProfileSettings {
  return {
    muted: false,
    quality: "high",
  };
}

export function createDefaultProfile(slotIndex: 0 | 1 | 2 | 3, customName?: string): PlayerProfile {
  const now = new Date().toISOString();
  const defaultName = `Builder ${slotIndex + 1}`;
  return {
    id: PROFILE_SLOT_IDS[slotIndex],
    slotIndex,
    name: customName ? sanitizeProfileName(customName, defaultName) : defaultName,
    avatarColor: DEFAULT_AVATAR_COLORS[slotIndex],
    createdAt: now,
    updatedAt: now,
    sites: createDefaultSitesProgress(),
    certificates: [],
    masterBuilderUnlocked: false,
    settings: createDefaultSettings(),
  };
}

export function createDefaultSaveDocument(): ProfileSaveDocument {
  return {
    schemaVersion: SAVE_SCHEMA_VERSION,
    activeProfileId: PROFILE_SLOT_IDS[0],
    profiles: [
      createDefaultProfile(0),
      createDefaultProfile(1),
      createDefaultProfile(2),
      createDefaultProfile(3),
    ],
    updatedAt: new Date().toISOString(),
  };
}

function isSiteId(value: unknown): value is SiteId {
  return typeof value === "string" && (SITE_IDS as readonly string[]).includes(value);
}

function isCertificateAwardId(value: unknown): value is CertificateAwardId {
  return value === "master-builder" || isSiteId(value);
}

function isQualityLevel(value: unknown): value is QualityLevel {
  return value === "high" || value === "medium" || value === "low";
}

/**
 * Strictly deduplicates certificates by `awardId` (at most 1 per site and 1 master-builder).
 */
export function deduplicateCertificates(certs: readonly CertificateRecord[]): CertificateRecord[] {
  const byAwardId = new Map<CertificateAwardId, CertificateRecord>();
  for (const cert of certs) {
    if (!cert || !isCertificateAwardId(cert.awardId)) continue;
    if (!byAwardId.has(cert.awardId)) {
      const siteId = isSiteId(cert.awardId) ? cert.awardId : undefined;
      const defaultTitle = siteId
        ? SITES_METADATA[siteId].certificateTitle
        : MASTER_BUILDER_CERTIFICATE_TITLE;
      byAwardId.set(cert.awardId, {
        awardId: cert.awardId,
        title: typeof cert.title === "string" && cert.title.trim() ? cert.title.trim() : defaultTitle,
        playerName: typeof cert.playerName === "string" && cert.playerName.trim() ? cert.playerName.trim() : "Builder",
        awardedAt: typeof cert.awardedAt === "string" && cert.awardedAt ? cert.awardedAt : new Date().toISOString(),
        ...(siteId ? { siteId } : {}),
      });
    }
  }
  return Array.from(byAwardId.values());
}

function normalizeSiteProgress(siteId: SiteId, raw: unknown): SiteProgress {
  const totalSteps = SITES_METADATA[siteId].totalSteps;
  if (!raw || typeof raw !== "object") {
    return createEmptySiteProgress(siteId);
  }
  const obj = raw as Record<string, unknown>;
  const completed = Boolean(obj.completed);
  const rawStep = typeof obj.currentStep === "number" && Number.isFinite(obj.currentStep) ? obj.currentStep : 0;
  const currentStep = completed
    ? totalSteps
    : Math.max(0, Math.min(totalSteps, Math.floor(rawStep)));

  const progress: SiteProgress = {
    completed,
    currentStep,
    totalSteps,
  };
  if (completed && typeof obj.completedAt === "string" && obj.completedAt) {
    progress.completedAt = obj.completedAt;
  }
  if (obj.counters && typeof obj.counters === "object" && !Array.isArray(obj.counters)) {
    const cleanCounters: Record<string, number> = {};
    for (const [k, v] of Object.entries(obj.counters as Record<string, unknown>)) {
      if (typeof v === "number" && Number.isFinite(v)) {
        cleanCounters[k] = v;
      }
    }
    if (Object.keys(cleanCounters).length > 0) {
      progress.counters = cleanCounters;
    }
  }
  return progress;
}

function normalizeProfile(slotIndex: 0 | 1 | 2 | 3, raw: unknown): PlayerProfile {
  const fallback = createDefaultProfile(slotIndex);
  if (!raw || typeof raw !== "object") {
    return fallback;
  }
  const obj = raw as Record<string, unknown>;
  const rawSites = (obj.sites && typeof obj.sites === "object" ? obj.sites : {}) as Record<string, unknown>;

  const sites: Record<SiteId, SiteProgress> = {
    garage: normalizeSiteProgress("garage", rawSites.garage),
    quarry: normalizeSiteProgress("quarry", rawSites.quarry),
    road: normalizeSiteProgress("road", rawSites.road),
    skyscraper: normalizeSiteProgress("skyscraper", rawSites.skyscraper),
    snowplow: normalizeSiteProgress("snowplow", rawSites.snowplow),
    goldmine: normalizeSiteProgress("goldmine", rawSites.goldmine),
  };

  const allCompleted = SITE_IDS.every((id) => sites[id].completed);
  const rawSettings = (obj.settings && typeof obj.settings === "object" ? obj.settings : {}) as Record<string, unknown>;
  const settings: ProfileSettings = {
    muted: Boolean(rawSettings.muted),
    quality: isQualityLevel(rawSettings.quality) ? rawSettings.quality : "high",
  };

  const rawCerts = Array.isArray(obj.certificates) ? (obj.certificates as CertificateRecord[]) : [];

  return {
    id: PROFILE_SLOT_IDS[slotIndex],
    slotIndex,
    name: typeof obj.name === "string" ? sanitizeProfileName(obj.name, fallback.name) : fallback.name,
    avatarColor:
      typeof obj.avatarColor === "string" && obj.avatarColor.trim()
        ? obj.avatarColor.trim()
        : fallback.avatarColor,
    createdAt: typeof obj.createdAt === "string" && obj.createdAt ? obj.createdAt : fallback.createdAt,
    updatedAt: typeof obj.updatedAt === "string" && obj.updatedAt ? obj.updatedAt : fallback.updatedAt,
    sites,
    certificates: deduplicateCertificates(rawCerts),
    masterBuilderUnlocked: Boolean(obj.masterBuilderUnlocked) || allCompleted,
    settings,
  };
}

export function validateAndMigrateSaveDocument(raw: unknown): ProfileSaveDocument {
  if (!raw || typeof raw !== "object") {
    return createDefaultSaveDocument();
  }
  const obj = raw as Record<string, unknown>;
  if (obj.schemaVersion !== SAVE_SCHEMA_VERSION && obj.schemaVersion !== undefined) {
    throw new Error(`Unsupported save schemaVersion: ${String(obj.schemaVersion)}`);
  }

  const rawProfiles = Array.isArray(obj.profiles) ? obj.profiles : [];
  const byId = new Map<string, unknown>();
  for (const item of rawProfiles) {
    if (item && typeof item === "object" && typeof (item as { id?: unknown }).id === "string") {
      byId.set((item as { id: string }).id, item);
    }
  }

  const profiles: PlayerProfile[] = ([0, 1, 2, 3] as const).map((slotIndex) => {
    const slotId = PROFILE_SLOT_IDS[slotIndex];
    const matched = byId.get(slotId) ?? rawProfiles[slotIndex];
    return normalizeProfile(slotIndex, matched);
  });

  const activeValid = profiles.some((p) => p.id === obj.activeProfileId);

  return {
    schemaVersion: SAVE_SCHEMA_VERSION,
    activeProfileId: activeValid ? (obj.activeProfileId as string) : PROFILE_SLOT_IDS[0],
    profiles,
    updatedAt: typeof obj.updatedAt === "string" && obj.updatedAt ? obj.updatedAt : new Date().toISOString(),
  };
}
