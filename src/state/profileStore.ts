/**
 * Reactive Profile Store.
 * UI layers ONLY access persistence through profileStore -> StorageAdapter<ProfileSaveDocument>.
 * Guarantees 4 isolated family profiles, strict per-site/master-builder certificate deduplication,
 * and clean exportBundle / importBundle round-trips.
 */
import { createStorageAdapter, type PortableBundle, type StorageAdapter } from "../storage";
import {
  MASTER_BUILDER_CERTIFICATE_TITLE,
  SITE_IDS,
  SITES_METADATA,
  type CertificateAwardId,
  type CertificateRecord,
  type PlayerProfile,
  type ProfileSettings,
  type SiteId,
  type SiteProgress,
} from "./gameTypes";
import {
  createDefaultProfile,
  createDefaultSaveDocument,
  deduplicateCertificates,
  sanitizeProfileName,
  validateAndMigrateSaveDocument,
  type ProfileSaveDocument,
} from "./saveSchema";

export const APP_STORAGE_ID = "tonka-reconstruction-3d";
export const SAVE_RECORD_ID = "family-profiles-v1";

export type ProfileStoreListener = (doc: ProfileSaveDocument) => void;

export interface CompleteSiteResult {
  doc: ProfileSaveDocument;
  certificate: CertificateRecord;
  masterBuilderAwarded: boolean;
  masterCertificate?: CertificateRecord;
}

export class ProfileStore {
  private readonly adapter: StorageAdapter<ProfileSaveDocument>;
  private readonly listeners = new Set<ProfileStoreListener>();
  private doc: ProfileSaveDocument = createDefaultSaveDocument();
  private initialized = false;
  private initPromise: Promise<ProfileSaveDocument> | null = null;

  constructor(adapter?: StorageAdapter<ProfileSaveDocument>) {
    this.adapter =
      adapter ??
      createStorageAdapter<ProfileSaveDocument>({
        tier: 1,
        appId: APP_STORAGE_ID,
      });
  }

  private emit(): void {
    const snapshot = this.getSnapshot();
    for (const listener of this.listeners) {
      listener(snapshot);
    }
  }

  private cloneDoc(doc: ProfileSaveDocument): ProfileSaveDocument {
    return JSON.parse(JSON.stringify(doc)) as ProfileSaveDocument;
  }

  private async persist(nextDoc: ProfileSaveDocument): Promise<ProfileSaveDocument> {
    const normalized = validateAndMigrateSaveDocument({
      ...nextDoc,
      updatedAt: new Date().toISOString(),
    });
    this.doc = normalized;
    await this.adapter.upsert(SAVE_RECORD_ID, normalized);
    this.emit();
    return this.getSnapshot();
  }

  async init(): Promise<ProfileSaveDocument> {
    if (this.initialized) {
      return this.getSnapshot();
    }
    if (!this.initPromise) {
      this.initPromise = (async () => {
        const existing = await this.adapter.get(SAVE_RECORD_ID);
        if (existing?.data) {
          this.doc = validateAndMigrateSaveDocument(existing.data);
        } else {
          this.doc = createDefaultSaveDocument();
          await this.adapter.upsert(SAVE_RECORD_ID, this.doc);
        }
        this.initialized = true;
        this.emit();
        return this.getSnapshot();
      })();
    }
    return this.initPromise;
  }

  getSnapshot(): ProfileSaveDocument {
    return this.cloneDoc(this.doc);
  }

  getActiveProfile(): PlayerProfile {
    const found = this.doc.profiles.find((p) => p.id === this.doc.activeProfileId) ?? this.doc.profiles[0];
    return JSON.parse(JSON.stringify(found)) as PlayerProfile;
  }

  subscribe(listener: ProfileStoreListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  async selectProfile(profileId: string): Promise<ProfileSaveDocument> {
    await this.init();
    if (!this.doc.profiles.some((p) => p.id === profileId)) {
      throw new Error(`Unknown profile id: ${profileId}`);
    }
    const next = this.cloneDoc(this.doc);
    next.activeProfileId = profileId;
    return this.persist(next);
  }

  async renameProfile(profileId: string, newName: string): Promise<ProfileSaveDocument> {
    await this.init();
    const next = this.cloneDoc(this.doc);
    const target = next.profiles.find((p) => p.id === profileId);
    if (!target) {
      throw new Error(`Unknown profile id: ${profileId}`);
    }
    target.name = sanitizeProfileName(newName, `Builder ${target.slotIndex + 1}`);
    target.updatedAt = new Date().toISOString();
    return this.persist(next);
  }

  async resetProfile(profileId: string): Promise<ProfileSaveDocument> {
    await this.init();
    const next = this.cloneDoc(this.doc);
    const idx = next.profiles.findIndex((p) => p.id === profileId);
    if (idx === -1) {
      throw new Error(`Unknown profile id: ${profileId}`);
    }
    const existing = next.profiles[idx];
    next.profiles[idx] = createDefaultProfile(existing.slotIndex, existing.name);
    return this.persist(next);
  }

  async updateSettings(partial: Partial<ProfileSettings>): Promise<ProfileSaveDocument> {
    await this.init();
    const next = this.cloneDoc(this.doc);
    const active = next.profiles.find((p) => p.id === next.activeProfileId) ?? next.profiles[0];
    active.settings = { ...active.settings, ...partial };
    active.updatedAt = new Date().toISOString();
    return this.persist(next);
  }

  async updateSiteProgress(siteId: SiteId, progress: Partial<SiteProgress>): Promise<ProfileSaveDocument> {
    await this.init();
    const next = this.cloneDoc(this.doc);
    const active = next.profiles.find((p) => p.id === next.activeProfileId) ?? next.profiles[0];
    const current = active.sites[siteId];
    const totalSteps = SITES_METADATA[siteId].totalSteps;
    const completed = progress.completed ?? current.completed;
    const nextStep =
      progress.currentStep !== undefined
        ? Math.max(0, Math.min(totalSteps, Math.floor(progress.currentStep)))
        : current.currentStep;

    active.sites[siteId] = {
      ...current,
      ...progress,
      completed,
      totalSteps,
      currentStep: completed ? totalSteps : nextStep,
    };
    active.updatedAt = new Date().toISOString();
    return this.persist(next);
  }

  private upsertCertificateOnProfile(
    profile: PlayerProfile,
    awardId: CertificateAwardId,
    title?: string,
  ): { certificate: CertificateRecord; created: boolean } {
    const existingIdx = profile.certificates.findIndex((c) => c.awardId === awardId);
    if (existingIdx !== -1) {
      const existing = profile.certificates[existingIdx];
      profile.certificates = deduplicateCertificates(profile.certificates);
      return { certificate: existing, created: false };
    }

    const siteId = awardId === "master-builder" ? undefined : awardId;
    const resolvedTitle =
      title ??
      (siteId ? SITES_METADATA[siteId].certificateTitle : MASTER_BUILDER_CERTIFICATE_TITLE);

    const createdCert: CertificateRecord = {
      awardId,
      title: resolvedTitle,
      playerName: profile.name,
      awardedAt: new Date().toISOString(),
      ...(siteId ? { siteId } : {}),
    };

    profile.certificates = deduplicateCertificates([...profile.certificates, createdCert]);
    return { certificate: createdCert, created: true };
  }

  async awardCertificate(awardId: CertificateAwardId, title?: string): Promise<CertificateRecord> {
    await this.init();
    const next = this.cloneDoc(this.doc);
    const active = next.profiles.find((p) => p.id === next.activeProfileId) ?? next.profiles[0];
    const { certificate } = this.upsertCertificateOnProfile(active, awardId, title);
    active.updatedAt = new Date().toISOString();
    await this.persist(next);
    return certificate;
  }

  async completeSite(siteId: SiteId): Promise<CompleteSiteResult> {
    await this.init();
    const next = this.cloneDoc(this.doc);
    const active = next.profiles.find((p) => p.id === next.activeProfileId) ?? next.profiles[0];
    const now = new Date().toISOString();
    const totalSteps = SITES_METADATA[siteId].totalSteps;

    active.sites[siteId] = {
      ...active.sites[siteId],
      completed: true,
      completedAt: active.sites[siteId].completedAt ?? now,
      currentStep: totalSteps,
      totalSteps,
    };

    const { certificate } = this.upsertCertificateOnProfile(active, siteId);

    let masterBuilderAwarded = false;
    let masterCertificate: CertificateRecord | undefined;
    const allDone = SITE_IDS.every((id) => active.sites[id].completed);
    if (allDone) {
      active.masterBuilderUnlocked = true;
      const masterRes = this.upsertCertificateOnProfile(active, "master-builder");
      masterBuilderAwarded = masterRes.created;
      masterCertificate = masterRes.certificate;
    }

    active.updatedAt = now;
    const savedDoc = await this.persist(next);
    return {
      doc: savedDoc,
      certificate,
      masterBuilderAwarded,
      masterCertificate,
    };
  }

  async exportBundle(): Promise<PortableBundle<ProfileSaveDocument>> {
    await this.init();
    await this.adapter.upsert(SAVE_RECORD_ID, this.doc);
    return this.adapter.exportBundle();
  }

  async importBundle(
    bundle: PortableBundle<ProfileSaveDocument>,
    mode: "merge" | "replace" = "replace",
  ): Promise<ProfileSaveDocument> {
    await this.init();
    await this.adapter.importBundle(bundle, mode);
    const loaded = await this.adapter.get(SAVE_RECORD_ID);
    const migrated = validateAndMigrateSaveDocument(loaded?.data);
    return this.persist(migrated);
  }
}

export const profileStore = new ProfileStore();
