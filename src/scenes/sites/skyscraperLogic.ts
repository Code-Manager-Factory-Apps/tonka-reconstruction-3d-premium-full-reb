/** Pure state transitions for the tower crane site. Grid coordinates are zero based. */
export const SKY_BAYS = 3;
export const SKY_FLOORS = 6;
export type SkyCell = { bay: number; floor: number };
export interface SkyscraperState {
  craneBay: number;
  hookHeight: number;
  heldGirder: boolean;
  placed: SkyCell[];
  lastDrop: "none" | "placed" | "bounced";
}
export const createSkyscraperState = (): SkyscraperState => ({ craneBay: 0, hookHeight: 0, heldGirder: false, placed: [], lastDrop: "none" });
export const skyscraperWon = (s: SkyscraperState): boolean => s.placed.length === SKY_BAYS * SKY_FLOORS;
export const skyTarget = (s: SkyscraperState): SkyCell => ({ bay: s.placed.length % SKY_BAYS, floor: Math.floor(s.placed.length / SKY_BAYS) });
export function swingCrane(s: SkyscraperState, delta: number): SkyscraperState {
  return { ...s, craneBay: clamp(Math.round(s.craneBay + delta), 0, SKY_BAYS - 1) };
}
export function hoistCrane(s: SkyscraperState, delta: number): SkyscraperState {
  return { ...s, hookHeight: clamp(s.hookHeight + delta, 0, SKY_FLOORS) };
}
export function pickGirder(s: SkyscraperState): SkyscraperState {
  return skyscraperWon(s) ? s : { ...s, heldGirder: true, lastDrop: "none" };
}
export function releaseGirder(s: SkyscraperState): SkyscraperState {
  if (!s.heldGirder) return s;
  const target = skyTarget(s);
  const correct = s.craneBay === target.bay && s.hookHeight === target.floor;
  return correct
    ? { ...s, heldGirder: false, placed: [...s.placed, target], lastDrop: "placed" }
    // The failed girder snaps straight back to the hook; the player never loses a piece.
    : { ...s, heldGirder: true, craneBay: target.bay, hookHeight: target.floor, lastDrop: "bounced" };
}
export const resetSkyscraper = createSkyscraperState;
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));
