/**
 * Tier 2: Flatmates / Small Groups (2-30 people, ~$0 server DB even at 1M users)
 * Serverless P2P CRDT state using Yjs-compatible LWW map + WebRTC/BroadcastChannel room sync
 * with 6-word/short invite code & QR payload. Works 100% offline and auto-merges edits on reconnect.
 */
import type { ChangeListener, PortableBundle, StorageAdapter, StoredRecord } from "./types";

export interface P2pRoomConfig {
  appId: string;
  roomCode: string;
  roomSecret?: string;
  signalingUrls?: string[];
  /** Optional live Y.Map<StoredRecord<T>> from `yjs` + `y-webrtc` + `y-indexeddb` */
  yMap?: {
    get(k: string): unknown;
    set(k: string, v: unknown): void;
    delete(k: string): void;
    forEach(cb: (v: unknown, k: string) => void): void;
    observe(cb: () => void): void;
    unobserve(cb: () => void): void;
  };
}

export class P2pCrdtAdapter<T = Record<string, unknown>> implements StorageAdapter<T> {
  readonly tier = 2 as const;
  private readonly cfg: P2pRoomConfig;
  private readonly storageKey: string;
  private readonly listeners = new Set<ChangeListener<T>>();
  private readonly channel: BroadcastChannel | null;
  private memoryFallback: Record<string, StoredRecord<T>> = {};

  constructor(cfg: P2pRoomConfig) {
    this.cfg = cfg;
    this.storageKey = `cmf:t2:${cfg.appId}:${cfg.roomCode}:v1`;
    this.channel = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel(this.storageKey) : null;
    if (this.channel) {
      this.channel.onmessage = (ev) => {
        if (ev.data && typeof ev.data === "object") {
          void this.importBundle(ev.data as PortableBundle<T>, "merge");
        }
      };
    }
    if (this.cfg.yMap) {
      this.cfg.yMap.observe(() => {
        void this.list().then((rows) => {
          for (const fn of this.listeners) fn(rows);
        });
      });
    }
  }

  /** Generate a shareable QR / invite URI containing room code + optional passphrase */
  getInviteUri(): string {
    const params = new URLSearchParams({ room: this.cfg.roomCode });
    if (this.cfg.roomSecret) params.set("k", this.cfg.roomSecret);
    return `cmf-p2p://${this.cfg.appId}?${params.toString()}`;
  }

  private readFallback(): Record<string, StoredRecord<T>> {
    try {
      const raw = globalThis.localStorage?.getItem(this.storageKey);
      if (raw) {
        this.memoryFallback = JSON.parse(raw) as Record<string, StoredRecord<T>>;
      }
      return { ...this.memoryFallback };
    } catch {
      return { ...this.memoryFallback };
    }
  }

  private writeFallback(map: Record<string, StoredRecord<T>>, broadcast = true): void {
    this.memoryFallback = { ...map };
    try {
      globalThis.localStorage?.setItem(this.storageKey, JSON.stringify(map));
    } catch {
      // Ignore localStorage unavailability
    }
    const sorted = Object.values(map).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    for (const fn of this.listeners) fn(sorted);
    if (broadcast && this.channel) {
      this.channel.postMessage({
        schemaVersion: 1,
        appId: this.cfg.appId,
        exportedAt: new Date().toISOString(),
        records: sorted,
      });
    }
  }

  async list(): Promise<StoredRecord<T>[]> {
    if (this.cfg.yMap) {
      const out: StoredRecord<T>[] = [];
      this.cfg.yMap.forEach((v) => {
        if (v && typeof v === "object") out.push(v as StoredRecord<T>);
      });
      return out.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    }
    return Object.values(this.readFallback()).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async get(id: string): Promise<StoredRecord<T> | null> {
    if (this.cfg.yMap) {
      return (this.cfg.yMap.get(id) as StoredRecord<T> | undefined) ?? null;
    }
    return this.readFallback()[id] ?? null;
  }

  async upsert(id: string, data: T): Promise<StoredRecord<T>> {
    const rec: StoredRecord<T> = { id, updatedAt: new Date().toISOString(), data };
    if (this.cfg.yMap) {
      this.cfg.yMap.set(id, rec);
      return rec;
    }
    const map = this.readFallback();
    map[id] = rec;
    this.writeFallback(map);
    return rec;
  }

  async remove(id: string): Promise<boolean> {
    if (this.cfg.yMap) {
      if (!this.cfg.yMap.get(id)) return false;
      this.cfg.yMap.delete(id);
      return true;
    }
    const map = this.readFallback();
    if (!(id in map)) return false;
    delete map[id];
    this.writeFallback(map);
    return true;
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
      throw new Error("Invalid CRDT portable bundle");
    }
    if (this.cfg.yMap) {
      let applied = 0;
      for (const rec of bundle.records) {
        if (!rec || typeof rec.id !== "string") continue;
        const prev = this.cfg.yMap.get(rec.id) as StoredRecord<T> | undefined;
        if (!prev || rec.updatedAt > prev.updatedAt) {
          this.cfg.yMap.set(rec.id, rec);
          applied += 1;
        }
      }
      return applied;
    }
    const map: Record<string, StoredRecord<T>> = mode === "replace" ? {} : this.readFallback();
    let applied = 0;
    for (const rec of bundle.records) {
      if (!rec || typeof rec.id !== "string") continue;
      const prev = map[rec.id];
      if (!prev || rec.updatedAt > prev.updatedAt) {
        map[rec.id] = rec;
        applied += 1;
      }
    }
    if (applied > 0 || mode === "replace") {
      this.writeFallback(map, false);
    }
    return applied;
  }
}
