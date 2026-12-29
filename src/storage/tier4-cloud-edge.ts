/**
 * Tier 4: Managed Cloud Edge Adapter (Cloudflare Workers+D1/R2 or Supabase REST)
 * Zero personal-VPS footprint; strict Bearer JWT expiry check at use + HTTPS enforcement.
 */
import type { ChangeListener, PortableBundle, StorageAdapter, StoredRecord } from "./types";

export interface Tier4Config {
  appId: string;
  collection: string;
  endpointUrl: string;
  getAccessToken: () => Promise<string | null>;
  tokenExpiresAtMs?: () => number;
  timeoutMs?: number;
}

export class Tier4CloudEdgeAdapter<T = Record<string, unknown>> implements StorageAdapter<T> {
  readonly tier = 4 as const;
  private readonly baseUrl: string;
  private readonly cfg: Tier4Config;
  private readonly listeners = new Set<ChangeListener<T>>();

  constructor(cfg: Tier4Config) {
    const parsed = new URL(cfg.endpointUrl);
    if (parsed.protocol !== "https:" && parsed.hostname !== "localhost" && parsed.hostname !== "127.0.0.1") {
      throw new Error("Tier 4 endpoint must use HTTPS");
    }
    this.baseUrl = cfg.endpointUrl.replace(/\/+$/, "");
    this.cfg = cfg;
  }

  private async authHeaders(): Promise<Record<string, string>> {
    if (this.cfg.tokenExpiresAtMs && Date.now() >= this.cfg.tokenExpiresAtMs()) {
      throw new Error("Session token expired; re-authentication required");
    }
    const token = await this.cfg.getAccessToken();
    if (!token) throw new Error("Missing authentication token");
    return {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    };
  }

  private async req<R>(path: string, init: RequestInit = {}): Promise<R> {
    const headers = await this.authHeaders();
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), this.cfg.timeoutMs ?? 12000);
    try {
      const resp = await fetch(`${this.baseUrl}${path}`, {
        ...init,
        headers: { ...headers, ...(init.headers as Record<string, string> | undefined) },
        signal: ctrl.signal,
      });
      if (!resp.ok) {
        throw new Error(`Cloud storage error HTTP ${resp.status}`);
      }
      if (resp.status === 204) return undefined as R;
      return (await resp.json()) as R;
    } finally {
      clearTimeout(timer);
    }
  }

  private notify(records: StoredRecord<T>[]): void {
    for (const fn of this.listeners) fn(records);
  }

  async list(): Promise<StoredRecord<T>[]> {
    return this.req<StoredRecord<T>[]>(`/collections/${encodeURIComponent(this.cfg.collection)}/records`);
  }

  async get(id: string): Promise<StoredRecord<T> | null> {
    try {
      return await this.req<StoredRecord<T>>(
        `/collections/${encodeURIComponent(this.cfg.collection)}/records/${encodeURIComponent(id)}`,
      );
    } catch {
      return null;
    }
  }

  async upsert(id: string, data: T): Promise<StoredRecord<T>> {
    const rec = await this.req<StoredRecord<T>>(
      `/collections/${encodeURIComponent(this.cfg.collection)}/records/${encodeURIComponent(id)}`,
      { method: "PUT", body: JSON.stringify({ data }) },
    );
    const all = await this.list().catch(() => [rec]);
    this.notify(all);
    return rec;
  }

  async remove(id: string): Promise<boolean> {
    try {
      await this.req<void>(
        `/collections/${encodeURIComponent(this.cfg.collection)}/records/${encodeURIComponent(id)}`,
        { method: "DELETE" },
      );
      const all = await this.list().catch(() => []);
      this.notify(all);
      return true;
    } catch {
      return false;
    }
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
      throw new Error("Invalid cloud portable bundle");
    }
    if (mode === "replace") {
      const existing = await this.list();
      for (const row of existing) {
        await this.remove(row.id);
      }
    }
    let count = 0;
    for (const row of bundle.records) {
      if (!row || typeof row.id !== "string") continue;
      await this.upsert(row.id, row.data);
      count += 1;
    }
    return count;
  }
}
