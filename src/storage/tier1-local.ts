/**
 * Tier 1: Solo / Personal ($0 forever)
 * Local-first storage syncing with Tauri native store when running inside Tauri,
 * and localStorage when running as a standalone web app (with in-memory fallback for SSR/tests).
 */
import { isTauriRuntime, readNativeStore, writeNativeStore } from "../platform/bridge";
import type { ChangeListener, PortableBundle, StorageAdapter, StoredRecord } from "./types";

export class LocalShareAdapter<T = Record<string, unknown>> implements StorageAdapter<T> {
  readonly tier = 1 as const;
  private readonly key: string;
  private readonly appId: string;
  private readonly listeners = new Set<ChangeListener<T>>();
  private memoryMap: Record<string, StoredRecord<T>> = {};
  private nativeHydrated = false;
  private nativeHydrationPromise: Promise<void> | null = null;

  constructor(appId: string) {
    this.appId = appId;
    this.key = `cmf:t1:${appId}:v1`;
    this.memoryMap = this.readLocalStorage();
  }

  private readLocalStorage(): Record<string, StoredRecord<T>> {
    try {
      const raw = globalThis.localStorage?.getItem(this.key);
      return raw ? (JSON.parse(raw) as Record<string, StoredRecord<T>>) : {};
    } catch {
      return {};
    }
  }

  private async ensureNativeHydrated(): Promise<void> {
    if (!isTauriRuntime() || this.nativeHydrated) return;
    if (!this.nativeHydrationPromise) {
      this.nativeHydrationPromise = (async () => {
        const nativeMap = await readNativeStore<Record<string, StoredRecord<T>>>(this.key);
        if (nativeMap && typeof nativeMap === "object") {
          const merged: Record<string, StoredRecord<T>> = { ...this.memoryMap };
          for (const [id, rec] of Object.entries(nativeMap)) {
            if (!rec || typeof rec.id !== "string") continue;
            const existing = merged[id];
            if (!existing || rec.updatedAt >= existing.updatedAt) {
              merged[id] = rec;
            }
          }
          this.memoryMap = merged;
          try {
            globalThis.localStorage?.setItem(this.key, JSON.stringify(merged));
          } catch {
            // Ignore localStorage quota/availability errors
          }
        }
        this.nativeHydrated = true;
      })();
    }
    await this.nativeHydrationPromise;
  }

  private readMap(): Record<string, StoredRecord<T>> {
    if (globalThis.localStorage) {
      const lsMap = this.readLocalStorage();
      if (Object.keys(lsMap).length > 0) {
        this.memoryMap = lsMap;
      }
    }
    return { ...this.memoryMap };
  }

  private async writeMap(map: Record<string, StoredRecord<T>>): Promise<void> {
    this.memoryMap = { ...map };
    try {
      globalThis.localStorage?.setItem(this.key, JSON.stringify(map));
    } catch {
      // Fallback to in-memory map if localStorage is unavailable or full
    }
    if (isTauriRuntime()) {
      await writeNativeStore(this.key, map);
    }
    const sorted = this.sortRecords(map);
    for (const fn of this.listeners) fn(sorted);
  }

  private sortRecords(map: Record<string, StoredRecord<T>>): StoredRecord<T>[] {
    return Object.values(map).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async list(): Promise<StoredRecord<T>[]> {
    await this.ensureNativeHydrated();
    return this.sortRecords(this.readMap());
  }

  async get(id: string): Promise<StoredRecord<T> | null> {
    await this.ensureNativeHydrated();
    return this.readMap()[id] ?? null;
  }

  async upsert(id: string, data: T): Promise<StoredRecord<T>> {
    await this.ensureNativeHydrated();
    const map = this.readMap();
    const rec: StoredRecord<T> = { id, updatedAt: new Date().toISOString(), data };
    map[id] = rec;
    await this.writeMap(map);
    return rec;
  }

  async remove(id: string): Promise<boolean> {
    await this.ensureNativeHydrated();
    const map = this.readMap();
    if (!(id in map)) return false;
    delete map[id];
    await this.writeMap(map);
    return true;
  }

  subscribe(listener: ChangeListener<T>): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  async exportBundle(): Promise<PortableBundle<T>> {
    return {
      schemaVersion: 1,
      appId: this.appId,
      exportedAt: new Date().toISOString(),
      records: await this.list(),
    };
  }

  async importBundle(bundle: PortableBundle<T>, mode: "merge" | "replace" = "merge"): Promise<number> {
    await this.ensureNativeHydrated();
    if (!bundle || bundle.schemaVersion !== 1 || !Array.isArray(bundle.records)) {
      throw new Error("Invalid portable bundle");
    }
    const map: Record<string, StoredRecord<T>> = mode === "replace" ? {} : this.readMap();
    let count = 0;
    for (const rec of bundle.records) {
      if (!rec || typeof rec.id !== "string") continue;
      const prev = map[rec.id];
      if (!prev || rec.updatedAt >= prev.updatedAt) {
        map[rec.id] = rec;
        count += 1;
      }
    }
    await this.writeMap(map);
    return count;
  }
}
