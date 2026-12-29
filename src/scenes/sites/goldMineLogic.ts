/** Pure, repeatable dig and haul rules. Six of nine fixed spots contain gold. */
export const MINE_SPOT_COUNT = 9;
export const MINE_NUGGETS_TO_WIN = 6;
export const GOLD_SPOTS = [0, 1, 3, 4, 6, 8] as const;
export interface GoldMineState {
  dug: number[];
  nuggetsCarried: number;
  delivered: number;
  lastDig: "none" | "gold" | "rock";
}
export const createGoldMineState = (): GoldMineState => ({ dug: [], nuggetsCarried: 0, delivered: 0, lastDig: "none" });
export const goldMineWon = (s: GoldMineState): boolean => s.delivered === MINE_NUGGETS_TO_WIN;
export function digSpot(s: GoldMineState, spot: number): GoldMineState {
  if (!Number.isInteger(spot) || spot < 0 || spot >= MINE_SPOT_COUNT || s.dug.includes(spot) || goldMineWon(s)) return s;
  const gold = (GOLD_SPOTS as readonly number[]).includes(spot);
  return { ...s, dug: [...s.dug, spot], nuggetsCarried: s.nuggetsCarried + (gold ? 1 : 0), lastDig: gold ? "gold" : "rock" };
}
export function deliverNuggets(s: GoldMineState): GoldMineState {
  const delivered = Math.min(MINE_NUGGETS_TO_WIN, s.delivered + s.nuggetsCarried);
  return { ...s, delivered, nuggetsCarried: 0 };
}
export const resetGoldMine = createGoldMineState;
