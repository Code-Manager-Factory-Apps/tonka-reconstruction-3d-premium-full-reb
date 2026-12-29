import { beforeEach, describe, expect, it } from 'vitest';
import { ProfileStore } from '../../src/state/profileStore';
import { createDefaultSaveDocument, deduplicateCertificates, validateAndMigrateSaveDocument } from '../../src/state/saveSchema';
import { LocalShareAdapter } from '../../src/storage/tier1-local';
import type { ProfileSaveDocument } from '../../src/state/saveSchema';

describe('save schema and profile storage', () => {
  beforeEach(() => localStorage.clear());

  it('creates exactly four isolated named profile slots', () => {
    const doc = createDefaultSaveDocument();
    expect(doc.profiles.map((profile) => profile.id)).toEqual(['profile-1', 'profile-2', 'profile-3', 'profile-4']);
    expect(doc.profiles.map((profile) => profile.name)).toEqual(['Builder 1', 'Builder 2', 'Builder 3', 'Builder 4']);
  });

  it('keeps progress and certificates isolated between profiles', async () => {
    const adapter = new LocalShareAdapter<ProfileSaveDocument>('tonka-test');
    const store = new ProfileStore(adapter);
    await store.init();
    await store.completeSite('garage');
    await store.selectProfile('profile-2');
    expect(store.getActiveProfile().sites.garage.completed).toBe(false);
    expect(store.getActiveProfile().certificates).toHaveLength(0);
    await store.completeSite('quarry');
    await store.selectProfile('profile-1');
    expect(store.getActiveProfile().sites.garage.completed).toBe(true);
    expect(store.getActiveProfile().sites.quarry.completed).toBe(false);
  });

  it('persists after constructing a fresh store and deduplicates awards', async () => {
    const first = new ProfileStore(new LocalShareAdapter<ProfileSaveDocument>('tonka-reload-test'));
    await first.init();
    await first.completeSite('garage');
    await first.completeSite('garage');
    const second = new ProfileStore(new LocalShareAdapter<ProfileSaveDocument>('tonka-reload-test'));
    await second.init();
    expect(second.getActiveProfile().sites.garage.completed).toBe(true);
    expect(second.getActiveProfile().certificates.filter((cert) => cert.awardId === 'garage')).toHaveLength(1);
  });

  it('normalizes completed progress and drops duplicate or invalid certificates', () => {
    const doc = createDefaultSaveDocument();
    const profile = doc.profiles[0];
    const normalized = validateAndMigrateSaveDocument({
      ...doc,
      profiles: [{ ...profile, sites: { ...profile.sites, garage: { completed: true, currentStep: 1 } }, certificates: [
        { awardId: 'garage', title: 'Garage', playerName: 'A', awardedAt: '2026-01-01' },
        { awardId: 'garage', title: 'Duplicate', playerName: 'A', awardedAt: '2026-01-02' },
        { awardId: 'unknown', title: 'Bad', playerName: 'A', awardedAt: '2026-01-01' },
      ] }],
    });
    expect(normalized.profiles[0].sites.garage.currentStep).toBe(4);
    expect(normalized.profiles[0].certificates).toHaveLength(1);
    expect(deduplicateCertificates(normalized.profiles[0].certificates)).toHaveLength(1);
  });

  it('rejects unsupported schema versions and sanitizes profile names', async () => {
    expect(() => validateAndMigrateSaveDocument({ schemaVersion: 999 })).toThrow(/Unsupported save schemaVersion/);
    const store = new ProfileStore(new LocalShareAdapter<ProfileSaveDocument>('tonka-name-test'));
    await store.init();
    await store.renameProfile('profile-1', '  Ada\nBuilder  ');
    expect(store.getActiveProfile().name).toBe('Ada Builder');
  });
});
