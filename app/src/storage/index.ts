/**
 * Multi-Stage StorageAdapter Factory (Tiers 1-4 ready).
 * Default to Zero-Backend First (Tier 1) for offline-first Tonka Reconstruction 3D.
 */
import type { StorageAdapter } from "./types";
import { LocalShareAdapter } from "./tier1-local";
import { P2pCrdtAdapter, type P2pRoomConfig } from "./tier2-p2p-crdt";
import { PocketBaseFamilyAdapter, type PocketBaseConfig } from "./tier3-pocketbase";
import { Tier4CloudEdgeAdapter, type Tier4Config } from "./tier4-cloud-edge";

export type { ChangeListener, PortableBundle, StorageAdapter, StoredRecord } from "./types";
export { LocalShareAdapter } from "./tier1-local";
export { P2pCrdtAdapter, type P2pRoomConfig } from "./tier2-p2p-crdt";
export { PocketBaseFamilyAdapter, type PocketBaseConfig } from "./tier3-pocketbase";
export { Tier4CloudEdgeAdapter, type Tier4Config } from "./tier4-cloud-edge";

export type AdapterOptions =
  | { tier: 1; appId: string }
  | ({ tier: 2 } & P2pRoomConfig)
  | ({ tier: 3 } & PocketBaseConfig)
  | ({ tier: 4 } & Tier4Config);

export function createStorageAdapter<T = Record<string, unknown>>(opts: AdapterOptions): StorageAdapter<T> {
  if (opts.tier === 1) return new LocalShareAdapter<T>(opts.appId);
  if (opts.tier === 2) return new P2pCrdtAdapter<T>(opts);
  if (opts.tier === 3) return new PocketBaseFamilyAdapter<T>(opts);
  if (opts.tier === 4) return new Tier4CloudEdgeAdapter<T>(opts);
  throw new Error("Unsupported storage tier");
}
