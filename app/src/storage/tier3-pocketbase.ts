/**
 * Tier 3: Friends & Family (Trusted Inner Circle, $0 extra)
 * Strict owner-scoped PocketBase REST adapter with local offline cache fallback.
 * NEVER use personal/vm1 PocketBase for public/community apps (use Tier 4 Cloudflare/Supabase for public scale).
 */
import type { ChangeListener, PortableBundle, StorageAdapter, StoredRecord } from "./types";

export interface PocketBaseConfig {
  appId: string;
  baseUrl: string;
  collection: string;
  authToken: string;
  ownerId: string;
}

interface PbRow<T> {
  id: string;
  record_key?: string;
  updated?: string;
  payload?: T;
}

export class PocketBaseFamilyAdapter<T = Record<string, unknown>> implements StorageAdapter<T> {
  readonly tier = 3 as const;
  private readonly cfg: PocketBaseConfig;
  private readonly cacheKey: string;
  private readonly listeners = new Set<ChangeListener<T>>();
  private memoryCache: StoredRecord<T>[] = [];

  constructor(cfg: PocketBaseConfig) {
    this.cfg = { ...cfg, baseUrl: cfg.baseUrl.replace(/\/+$/, "") };
    this.cacheKey = `cmf:t3:${cfg.appId}:${cfg.collection}:cache`;
  }

  private headers(): Record<string, string> {
    return {
      Authorization: `Bearer ${this.cfg.authToken}`,
      "Content-Type": "application/json",
    };
  }

  private readCache(): StoredRecord<T>[] {
    try {
      const raw = globalThis.localStorage?.getItem(this.cacheKey);
      if (raw) {
        this.memoryCache = JSON.parse(raw) as StoredRecord<T>[];
      }
      return [...this.memoryCache];
    } catch {
      return [...this.memoryCache];
    }
  }

  private writeCache(rows: StoredRecord<T>[]): void {
    this.memoryCache = [...rows];
    try {
      globalThis.localStorage?.setItem(this.cacheKey, JSON.stringify(rows));
    } catch {
      // Ignore localStorage unavailability
    }
    for (const fn of this.listeners) fn(rows);
  }

  async list(): Promise<StoredRecord<T>[]> {
    try {
      const url = `${this.cfg.baseUrl}/api/collections/${encodeURIComponent(this.cfg.collection)}/records?perPage=200`;
      const res = await fetch(url, { headers: this.headers() });
      if (!res.ok) return this.readCache();
      const body = (await res.json()) as { items?: PbRow<T>[] };
      const mapped: StoredRecord<T>[] = (body.items ?? []).map((it) => ({
        id: it.record_key || it.id,
        updatedAt: it.updated || new Date().toISOString(),
        data: (it.payload ?? {}) as T,
      }));
      this.writeCache(mapped);
      return mapped;
    } catch {
      return this.readCache();
    }
  }

  async get(id: string): Promise<StoredRecord<T> | null> {
    const rows = await this.list();
    return rows.find((r) => r.id === id) ?? null;
  }

  async upsert(id: string, data: T): Promise<StoredRecord<T>> {
    const rec: StoredRecord<T> = { id, updatedAt: new Date().toISOString(), data };
    const url = `${this.cfg.baseUrl}/api/collections/${encodeURIComponent(this.cfg.collection)}/records`;
    await fetch(url, {
      method: "POST",
      headers: this.headers(),
      body: JSON.stringify({ owner: this.cfg.ownerId, record_key: id, payload: data }),
    });
    const cur = this.readCache().filter((r) => r.id !== id);
    this.writeCache([rec, ...cur]);
    return rec;
  }

  async remove(id: string): Promise<boolean> {
    const url = `${this.cfg.baseUrl}/api/collections/${encodeURIComponent(this.cfg.collection)}/records/${encodeURIComponent(id)}`;
    const res = await fetch(url, { method: "DELETE", headers: this.headers() });
    const next = this.readCache().filter((r) => r.id !== id);
    this.writeCache(next);
    return res.ok;
  }

  subscribe(listener: ChangeListener<T>): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  async exportBundle(): Promise<PortableBundle<T>> {
    return {
      schemaVersion: 1,
      appId: this.cfg.appId,
      exportedAt: new Date().toISOString(),
      records: await this.list(),
    };
  }

  async importBundle(bundle: PortableBundle<T>, mode: "merge" | "replace" = "merge"): Promise<number> {
    if (!bundle || bundle.schemaVersion !== 1 || !Array.isArray(bundle.records)) {
      throw new Error("Invalid PocketBase bundle");
    }
    if (mode === "replace") {
      const existing = await this.list();
      for (const item of existing) {
        await this.remove(item.id);
      }
    }
    let count = 0;
    for (const rec of bundle.records) {
      if (!rec || typeof rec.id !== "string") continue;
      await this.upsert(rec.id, rec.data);
      count += 1;
    }
    return count;
  }
}
